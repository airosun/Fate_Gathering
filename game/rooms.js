// Socket.IO rooms: create/join with a code, pick decks, play, rematch. Seats survive page refreshes via a token.
const crypto = require('crypto');
const R = require('../public/rules');
const { Game, GameError } = require('./engine');
const bot = require('./bot');
const CPU_DELAY = 700; // ms between CPU moves so players can follow along

const rooms = new Map();
const newCode = () => {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let c;
  do c = Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join(''); while (rooms.has(c));
  return c;
};

module.exports = function attach(io, store) {
  async function cardMap() {
    const list = await store.list();
    return Object.fromEntries(list.map((c) => [c.id, c]));
  }

  function seatOf(room, socket) { return room.seats.findIndex((s) => s && s.socketId === socket.id); }

  function lobbyInfo(room) {
    return {
      code: room.code,
      seats: room.seats.map((s) => s && { name: s.name, ready: !!s.deck, deckName: s.deck ? s.deck.name : null, connected: !!s.socketId || !!s.cpu, cpu: !!s.cpu, cpuDeck: s.cpu ? s.cpuChoice || 'random' : undefined }),
      spectators: room.spectators.size,
      started: !!room.game,
    };
  }

  function broadcast(room) {
    room.touched = Date.now();
    const info = lobbyInfo(room);
    for (const sid of io.of('/').adapter.rooms.get(room.code) || []) {
      const sock = io.sockets.sockets.get(sid);
      if (!sock) continue;
      const seat = seatOf(room, sock);
      sock.emit('state', { lobby: info, seat, game: room.game ? room.game.view(seat >= 0 ? seat : null) : null });
    }
  }

  function cpuSeat(room) { return room.seats.findIndex((s) => s && s.cpu); }

  // Runs the CPU's next move after a short pause, then keeps going while it's the CPU's turn to act.
  function scheduleBot(room) {
    const seat = cpuSeat(room);
    if (seat < 0 || !room.game || room.botTimer) return;
    if (!bot.needsAction(room.game, seat)) return;
    room.botTimer = setTimeout(() => {
      room.botTimer = null;
      const g = room.game;
      if (!g) return;
      try {
        const done = bot.takeAction(g, seat);
        if (!done) { g.log('The CPU could not find a move and concedes.'); g.lose(seat); }
      } catch (e) {
        console.error('CPU error', e);
        g.log('The CPU hit an error and concedes.');
        g.lose(seat);
      }
      broadcast(room);
      scheduleBot(room);
    }, CPU_DELAY);
  }

  function startIfReady(room, cards) {
    const cpu = cpuSeat(room);
    if (cpu >= 0 && !room.seats[cpu].deck && room.seats.every((s, i) => i === cpu || (s && s.deck))) {
      const choice = room.seats[cpu].cpuChoice;
      const d = R.STARTER_DECKS.find((x) => x.id === choice) || R.STARTER_DECKS[Math.floor(Math.random() * R.STARTER_DECKS.length)];
      room.seats[cpu].deck = { name: d.name, mystic: d.mystic, cards: d.cards };
    }
    if (room.seats.every((s) => s && s.deck)) {
      room.game = new Game(cards, room.seats.map((s) => ({ name: s.name, deck: s.deck })));
    }
  }

  function enter(socket, room, name, token) {
    socket.join(room.code);
    // reclaim a seat
    let seat = token ? room.seats.findIndex((s) => s && s.token === token) : -1;
    if (seat < 0 && !room.game) {
      seat = room.seats.findIndex((s) => !s);
      if (seat >= 0) room.seats[seat] = { name: String(name || 'Master').slice(0, 20), token: crypto.randomBytes(12).toString('hex') };
    }
    if (seat >= 0) {
      room.seats[seat].socketId = socket.id;
      socket.emit('seat', { code: room.code, token: room.seats[seat].token });
    } else {
      room.spectators.add(socket.id);
      socket.emit('seat', { code: room.code, token: null });
    }
    socket.data.code = room.code;
    broadcast(room);
  }

  io.on('connection', (socket) => {
    const err = (m) => socket.emit('problem', m);
    const room = () => rooms.get(socket.data.code);

    socket.on('create', ({ name }) => {
      const r = { code: newCode(), seats: [null, null], spectators: new Set(), game: null, touched: Date.now() };
      rooms.set(r.code, r);
      enter(socket, r, name);
    });

    socket.on('createCpu', ({ name }) => {
      const r = { code: newCode(), seats: [null, { name: 'CPU', cpu: true, token: null, cpuChoice: 'random' }], spectators: new Set(), game: null, touched: Date.now(), solo: true };
      rooms.set(r.code, r);
      enter(socket, r, name);
    });

    socket.on('cpuDeck', ({ id }) => {
      const r = room();
      const cpu = r ? cpuSeat(r) : -1;
      if (cpu < 0 || r.game || seatOf(r, socket) < 0) return;
      r.seats[cpu].cpuChoice = R.STARTER_DECKS.some((d) => d.id === id) ? id : 'random';
      broadcast(r);
    });

    socket.on('join', ({ code, name, token }) => {
      const r = rooms.get(String(code || '').toUpperCase().trim());
      if (!r) return err('No room with that code.');
      enter(socket, r, name, token);
    });

    socket.on('deck', async ({ deck }) => {
      const r = room();
      if (!r) return err('Join a room first.');
      const seat = seatOf(r, socket);
      if (seat < 0) return err('Spectators don\'t pick decks.');
      if (r.game) return err('The game has started.');
      const cards = await cardMap();
      const clean = { name: String(deck && deck.name || 'Deck').slice(0, 40), mystic: deck && deck.mystic, cards: {} };
      for (const [id, n] of Object.entries((deck && deck.cards) || {})) if (Number(n) > 0) clean.cards[id] = Number(n);
      const v = R.validateDeck(clean, cards);
      if (!v.ok) return err(v.errors.join(' '));
      r.seats[seat].deck = clean;
      startIfReady(r, cards);
      broadcast(r);
      scheduleBot(r);
    });

    socket.on('unready', () => {
      const r = room();
      if (!r || r.game) return;
      const seat = seatOf(r, socket);
      if (seat >= 0) { r.seats[seat].deck = null; broadcast(r); }
    });

    socket.on('act', (action) => {
      const r = room();
      if (!r || !r.game) return err('No game running.');
      const seat = seatOf(r, socket);
      if (seat < 0) return err('Spectators can\'t act.');
      try {
        r.game.act(seat, action);
      } catch (e) {
        if (e instanceof GameError) return err(e.message);
        console.error(e);
        return err('Something went wrong: ' + e.message);
      }
      broadcast(r);
      scheduleBot(r);
    });

    socket.on('rematch', () => {
      const r = room();
      if (!r || !r.game) return;
      if (seatOf(r, socket) < 0) return err('Spectators can\'t start a rematch.');
      if (r.game.winner === null) return err('Finish or concede the game first.');
      clearTimeout(r.botTimer);
      r.botTimer = null;
      r.game = null;
      r.seats.forEach((s) => s && (s.deck = null));
      broadcast(r);
    });

    socket.on('concede', () => {
      const r = room();
      if (!r || !r.game) return;
      const seat = seatOf(r, socket);
      if (seat < 0 || r.game.winner !== null) return;
      r.game.log(`${r.game.P(seat).name} concedes.`);
      r.game.lose(seat);
      clearTimeout(r.botTimer);
      r.botTimer = null;
      broadcast(r);
    });

    socket.on('disconnect', () => {
      const r = room();
      if (!r) return;
      r.spectators.delete(socket.id);
      const seat = seatOf(r, socket);
      if (seat >= 0) r.seats[seat].socketId = null;
      broadcast(r);
    });
  });

  // Drop rooms idle for 3 hours
  setInterval(() => {
    const cutoff = Date.now() - 3 * 3600 * 1000;
    for (const [code, r] of rooms) if (r.touched < cutoff) rooms.delete(code);
  }, 10 * 60 * 1000).unref();
};
