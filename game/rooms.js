// Socket.IO rooms: create/join with a code, pick decks, play, rematch. Seats survive page refreshes via a token.
const crypto = require('crypto');
const R = require('../public/rules');
const { Game, GameError } = require('./engine');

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
      seats: room.seats.map((s) => s && { name: s.name, ready: !!s.deck, deckName: s.deck ? s.deck.name : null, connected: !!s.socketId }),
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
      if (r.seats.every((s) => s && s.deck)) {
        r.game = new Game(cards, r.seats.map((s) => ({ name: s.name, deck: s.deck })));
      }
      broadcast(r);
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
    });

    socket.on('rematch', () => {
      const r = room();
      if (!r || !r.game) return;
      if (seatOf(r, socket) < 0) return err('Spectators can\'t start a rematch.');
      if (r.game.winner === null) return err('Finish or concede the game first.');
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
