(function () {
  const R = window.FGRules;
  const { render, esc } = window.FGCard;
  const $ = (id) => document.getElementById(id);
  const socket = io();

  let cards = {};
  let state = null;     // { lobby, seat, game }
  let ui = { mode: null }; // client-side interaction mode
  let myCode = null;

  const C = (id) => cards[id] || { id, name: id, type: 'unknown' };
  const G = () => state && state.game;
  const me = () => (G() && G().you != null ? G().you : null);
  const meP = () => G().players[me() ?? 0];
  const oppP = () => G().players[1 - (me() ?? 0)];

  function toast(msg, isErr) {
    const t = $('toast');
    t.textContent = msg;
    t.className = 'toast' + (isErr ? ' err' : '');
    t.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => (t.hidden = true), 3200);
  }

  const act = (a) => socket.emit('act', a);

  // ---------- lobby ----------
  $('nameIn').value = localStorage.getItem('fgName') || '';
  const saveName = () => localStorage.setItem('fgName', $('nameIn').value.trim());
  $('cpuBtn').onclick = () => { saveName(); socket.emit('createCpu', { name: $('nameIn').value.trim() || 'Master' }); };
  $('createBtn').onclick = () => { saveName(); socket.emit('create', { name: $('nameIn').value.trim() || 'Master' }); };
  $('joinBtn').onclick = () => {
    saveName();
    const code = $('codeIn').value.trim().toUpperCase();
    socket.emit('join', { code, name: $('nameIn').value.trim() || 'Master', token: localStorage.getItem('fgSeat:' + code) });
  };
  $('codeIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('joinBtn').click(); });
  $('copyLink').onclick = async () => {
    const link = `${location.origin}/play?room=${myCode}`;
    try { await navigator.clipboard.writeText(link); toast('Invite link copied.'); } catch { prompt('Invite link:', link); }
  };
  $('concedeBtn').onclick = () => { if (confirm('Concede this game?')) socket.emit('concede'); };

  socket.on('seat', ({ code, token }) => {
    myCode = code;
    if (token) localStorage.setItem('fgSeat:' + code, token);
    history.replaceState(null, '', '/play?room=' + code);
  });
  socket.on('problem', (m) => toast(m, true));
  socket.on('state', (s) => { state = s; draw(); });
  socket.on('connect', () => {
    const code = new URLSearchParams(location.search).get('room');
    if (code) socket.emit('join', { code, name: localStorage.getItem('fgName') || 'Master', token: localStorage.getItem('fgSeat:' + code.toUpperCase()) });
  });

  // ---------- deck pick ----------
  function savedDecks() { try { return JSON.parse(localStorage.getItem('fgDecks')) || []; } catch { return []; } }

  function drawPick() {
    const L = state.lobby;
    $('roomCode').textContent = L.code;
    const cpuOpts = [['random', 'Random starter deck'], ...R.STARTER_DECKS.map((d) => [d.id, d.name])];
    $('seats').innerHTML = L.seats.map((s, i) => s && s.cpu ? `<div class="seat cpu">
      <div class="seat-n">Player ${i + 1} · CPU</div>
      <div class="seat-name">CPU opponent</div>
      <label class="muted small">CPU deck</label>
      <select id="cpuDeckSel">${cpuOpts.map(([v, t]) => `<option value="${esc(v)}" ${s.cpuDeck === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
      <div class="muted small">The game starts as soon as you pick your deck.</div>
    </div>` : `<div class="seat ${state.seat === i ? 'mine' : ''}">
      <div class="seat-n">Player ${i + 1}${state.seat === i ? ' (you)' : ''}</div>
      ${s ? `<div class="seat-name">${esc(s.name)}</div><div class="${s.ready ? 'ok' : 'muted'}">${s.ready ? '✓ Ready — ' + esc(s.deckName) : 'Choosing a deck…'}</div>${s.connected ? '' : '<div class="muted small">disconnected</div>'}`
        : '<div class="muted">Waiting for a player… share the code.</div>'}
    </div>`).join('') + (L.spectators ? `<div class="muted small">${L.spectators} spectating</div>` : '');

    const sel = $('cpuDeckSel');
    if (sel) sel.onchange = () => socket.emit('cpuDeck', { id: sel.value });
    $('copyLink').hidden = L.seats.some((x) => x && x.cpu);
    if (state.seat < 0) { $('deckChoices').innerHTML = '<p class="muted">You are spectating. The game starts when both players pick decks.</p>'; return; }
    const mine = L.seats[state.seat];
    const options = [
      ...R.STARTER_DECKS.map((d) => ({ ...d, starter: true })),
      ...savedDecks().map((d) => ({ ...d, starter: false })),
    ];
    $('deckChoices').innerHTML = options.map((d, i) => {
      const v = R.validateDeck(d, cards);
      const m = C(d.mystic);
      return `<div class="deck-opt ${v.ok ? '' : 'bad'}">
        <div class="deck-title">${esc(d.name)} ${d.starter ? '<span class="tag">Starter</span>' : '<span class="tag own">Yours</span>'}</div>
        <div class="muted small">${esc(m.name || '')} · ${v.colors.join(' / ') || '—'} · ${v.total} cards</div>
        ${d.blurb ? `<div class="small">${esc(d.blurb)}</div>` : ''}
        ${v.ok ? '' : `<div class="err small">${esc(v.errors[0])}</div>`}
        <div class="deck-btns">
          <button data-use="${i}" ${v.ok ? '' : 'disabled'}>${mine && mine.ready && mine.deckName === d.name ? 'Selected ✓' : 'Use this deck'}</button>
          <a class="btn ghost" target="_blank" href="/decks?${d.starter ? 'from=' + d.id : 'deck=' + d.id}">${d.starter ? 'Tweak a copy' : 'Edit'}</a>
        </div>
      </div>`;
    }).join('');
    $('deckChoices').querySelectorAll('[data-use]').forEach((b) => (b.onclick = () => {
      const d = options[Number(b.dataset.use)];
      socket.emit('deck', { deck: { name: d.name, mystic: d.mystic, cards: d.cards } });
    }));
  }

  // ---------- main draw ----------
  function draw() {
    const g = G();
    $('lobby').hidden = !!state;
    $('pick').hidden = !state || !!g;
    $('game').hidden = !g;
    if (!g) { ui = { mode: null }; closeModal(); return drawPick(); }
    if (ui.mode && !modeStillValid()) ui = { mode: null };
    drawSide($('oppArea'), oppP(), false);
    drawSide($('meArea'), meP(), me() != null);
    drawHand();
    drawCenter();
    drawLog();
    drawModals();
  }

  function modeStillValid() {
    const g = G();
    if (ui.mode === 'attack') return g.phase === 'main1' && g.active === me();
    if (ui.mode === 'block') return g.phase === 'block' && g.active !== me();
    return !g.prompt || g.prompt.player !== me();
  }

  // ---------- board pieces ----------
  function servantHTML(s, isMine) {
    const g = G();
    const card = s.token || C(s.cardId);
    const attacking = g.combat && g.combat.attackers.includes(s.uid);
    const blockingFor = g.combat && Object.entries(g.combat.blocks || {}).find(([, b]) => b === s.uid);
    const cls = ['servant', s.exhausted ? 'exhausted' : '', attacking ? 'attacking' : '', blockingFor ? 'blocking' : ''];
    if (ui.mode === 'attack' && ui.picked && ui.picked.includes(s.uid)) cls.push('chosen');
    if (ui.mode === 'block' && ui.sel === s.uid) cls.push('chosen');
    if (ui.mode === 'target' && ui.picks && ui.picks.includes(s.uid)) cls.push('chosen');
    const pts = ui.mode === 'target' && ui.spec && ui.spec.type === 'split' ? ui.picks.filter((x) => x === s.uid).length : 0;
    let blockNote = '';
    if (blockingFor) blockNote = `<div class="note">blocking ${esc(nameOf(blockingFor[0]))}</div>`;
    if (ui.mode === 'block' && ui.blocks) {
      const b = Object.entries(ui.blocks).find(([, v]) => v === s.uid);
      if (b) blockNote = `<div class="note">→ ${esc(nameOf(b[0]))}</div>`;
    }
    const hpLow = s.hp < s.maxHp;
    return `<div class="${cls.join(' ')}" data-uid="${s.uid}" data-card="${esc(s.cardId)}" data-token="${s.token ? 1 : ''}">
      ${render(card, { lookup: C })}
      <div class="stats"><span class="atk ${s.atk > s.baseAtk ? 'up' : s.atk < s.baseAtk ? 'down' : ''}">⚔ ${s.atk}</span><span class="hp ${hpLow ? 'down' : s.maxHp > s.baseHp ? 'up' : ''}">♥ ${s.hp}/${s.maxHp}</span></div>
      ${s.token ? '' : `<div class="charges" title="NP charge">${'◆'.repeat(s.charges)}${'◇'.repeat(Math.max(0, (s.npCost || 0) - s.charges))}</div>`}
      ${s.statuses.length ? `<div class="statuses">${s.statuses.map((x) => `<span>${esc(x)}</span>`).join('')}</div>` : ''}
      ${s.ces.length ? `<div class="ces">${s.ces.map((ce) => `<span class="ce" data-ce="${ce.uid}" data-card="${esc(ce.cardId)}">${esc(ce.name)}</span>`).join('')}</div>` : ''}
      ${pts ? `<div class="pts">${pts}</div>` : ''}
      ${blockNote}
    </div>`;
  }

  function nameOf(uid) {
    for (const p of G().players) { const s = p.servants.find((x) => x.uid === uid); if (s) return s.name; }
    return '?';
  }

  function leylineHTML(p) {
    const counts = {};
    for (const l of p.leylines) {
      const k = l.cardId;
      counts[k] = counts[k] || { total: 0, ready: 0 };
      counts[k].total++;
      if (!l.exhausted) counts[k].ready++;
    }
    const sym = { 'leyline-buster-leyline': 'B', 'leyline-arts-leyline': 'A', 'leyline-quick-leyline': 'Q', 'leyline-chaldea-leyline': '✦' };
    return Object.entries(counts).map(([id, c]) => `<span class="ley ley-${sym[id] === '✦' ? 'C' : sym[id]}" data-card="${esc(id)}" title="${esc(C(id).name)}">${sym[id] || '?'} <b>${c.ready}</b>/${c.total}</span>`).join('') +
      (p.floating ? `<span class="ley ley-C">+${p.floating} floating</span>` : '') || '<span class="muted small">No Leylines</span>';
  }

  function drawSide(el, p, isMe) {
    const g = G();
    const isActive = g.active === p.index;
    const pts = ui.mode === 'target' && ui.spec && ui.spec.type === 'split' ? ui.picks.filter((x) => x === 'master').length : 0;
    const info = `<div class="info ${isActive ? 'active' : ''}" ${!isMe ? 'data-master="1"' : ''}>
      <div class="pname">${esc(p.name)} ${isActive ? '<span class="tag">Turn</span>' : ''}</div>
      <div class="hpbig ${p.hp <= 5 ? 'low' : ''}">♥ ${p.hp}</div>
      <div class="seals" title="Command Seals">${'<span class="seal on"></span>'.repeat(p.seals)}${'<span class="seal"></span>'.repeat(3 - p.seals)}</div>
      <div class="muted small">Deck ${p.deckCount} · Hand ${p.handCount} · Throne ${p.throne.length}</div>
      <div class="mystic">
        <div class="mname" data-card="${esc(p.mystic.id)}">${esc(p.mystic.name)}</div>
        ${p.mystic.skills.map((sk, i) => `<button class="skill" data-skill="${i}" ${isMe && sk.left === 0 ? '' : 'disabled'} title="${esc(sk.effect)}">${esc(sk.name)}${sk.left ? ` <span class="cd">${sk.left}</span>` : ''}</button>`).join('')}
      </div>
      ${pts ? `<div class="pts">${pts}</div>` : ''}
    </div>`;
    const fields = p.fields.map((f) => `<div class="field-card" data-field="${f.uid}" data-card="${esc(f.cardId)}">${esc(C(f.cardId).name)}</div>`).join('');
    const servants = p.servants.map((s) => servantHTML(s, isMe)).join('') || '<div class="empty">No Servants</div>';
    el.innerHTML = `${info}<div class="zone">
      <div class="row-top"><div class="leylines">${leylineHTML(p)}</div><div class="fields">${fields}</div></div>
      <div class="servants">${servants}</div></div>`;
  }

  function drawHand() {
    const p = meP();
    if (me() == null || !p.hand) { $('hand').innerHTML = ''; return; }
    $('hand').innerHTML = p.hand.map((h) => {
      const card = C(h.cardId);
      return `<div class="hcard ${h.payable ? 'payable' : ''}" data-hand="${h.uid}" data-card="${esc(h.cardId)}">${render(card, { lookup: C })}</div>`;
    }).join('');
  }

  const PHASE = { mulligan: 'Mulligan', main1: 'Main phase', block: 'Declare blockers', window: 'Battle', main2: 'Main phase 2', over: 'Game over' };

  function drawCenter() {
    const g = G();
    const mine = g.active === me();
    let msg = '', btns = '';
    if (g.phase === 'over') {
      msg = `<b>${esc(g.players[g.winner].name)}</b> wins!`;
      if (me() != null) btns = '<button data-do="rematch">Rematch (pick decks again)</button>';
    } else if (ui.mode === 'target') {
      msg = esc(ui.label) + targetHint();
      if (ui.spec.type === 'upTo' || ui.spec.type === 'split') btns += `<button data-do="confirmTarget">Confirm</button><button class="ghost" data-do="undoPick">Undo</button>`;
      if (ui.spec.optional) btns += '<button class="ghost" data-do="noTarget">No target</button>';
      btns += '<button class="ghost" data-do="cancel">Cancel</button>';
    } else if (ui.mode === 'attack') {
      msg = 'Click your Servants to choose attackers.';
      btns = `<button data-do="confirmAttack">Attack with ${ui.picked.length}</button><button class="ghost" data-do="cancel">Cancel</button>`;
    } else if (ui.mode === 'block') {
      msg = ui.sel ? `Now click the attacker ${esc(nameOf(ui.sel))} should block.` : 'Click one of your Servants, then the attacker it blocks.';
      btns = `<button data-do="confirmBlocks">Confirm blocks</button><button class="ghost" data-do="clearBlocks">Clear</button>`;
    } else if (g.prompt && g.prompt.player !== me()) {
      msg = `Waiting for ${esc(g.players[g.prompt.player].name)}…`;
    } else if (g.phase === 'mulligan') {
      msg = 'Mulligan step: keep your hand or draw a new 7.';
    } else if (g.phase === 'block') {
      if (!mine && me() != null) { ui = { mode: 'block', blocks: {}, sel: null }; return drawCenter(); }
      msg = `Waiting for ${esc(oppP().name)} to block…`;
    } else if (g.phase === 'window') {
      if (g.combat.priority === me()) {
        msg = 'Battle: fire NPs, play Command Codes or use Seals — or pass.';
        btns = '<button data-do="pass">Pass</button>';
      } else msg = `${esc(g.players[g.combat.priority].name)} may respond…`;
    } else if (mine) {
      msg = `${PHASE[g.phase]} — play cards, fire NPs, use skills.`;
      if (g.phase === 'main1') btns += '<button data-do="attack">Declare attack</button>';
      btns += `<button class="${g.phase === 'main1' ? 'ghost' : ''}" data-do="endTurn">End turn</button>`;
    } else {
      msg = `${esc(g.players[g.active].name)}'s turn — ${PHASE[g.phase]}.`;
    }
    $('centerBar').innerHTML = `<div class="turninfo">Turn ${g.turn || '—'} · ${PHASE[g.phase] || g.phase}${me() != null ? ` · Prana ${meP().prana}` : ''}</div>
      <div class="msg">${msg}</div><div class="btns">${btns}</div>`;
  }

  function targetHint() {
    const s = ui.spec;
    if (s.type === 'split') return ` <b>(${ui.picks.length}/${s.amount} assigned — click enemy Servants${s.master ? ' or the enemy Master' : ''})</b>`;
    if (s.type === 'upTo') return ` <b>(${ui.picks.length}/${s.count})</b>`;
    return '';
  }

  function drawLog() {
    const L = G().log;
    $('log').innerHTML = L.map((l) => `<div class="${l.startsWith('—') ? 'turnline' : ''}">${esc(l)}</div>`).join('');
    $('log').scrollTop = $('log').scrollHeight;
  }

  // ---------- modals ----------
  function closeModal() { $('modal').hidden = true; ui.modalKey = null; }

  function drawModals() {
    const g = G();
    const p = me() != null ? meP() : null;
    if (g.phase === 'mulligan' && p && !p.kept) {
      const key = 'mull' + p.mulligans + p.hand.map((h) => h.uid).join();
      if (ui.modalKey === key) return;
      ui.modalKey = key;
      ui.bottom = [];
      const need = p.mulligans;
      const box = $('modalBox');
      box.innerHTML = `<h3>Your opening hand</h3>
        <p class="muted small">${need ? `You've taken ${need} mulligan${need > 1 ? 's' : ''}. Pick ${need} card${need > 1 ? 's' : ''} to put on the bottom, then Keep.` : 'Keep these 7, or shuffle them back and draw 7 new cards.'}</p>
        <div class="modal-cards">${p.hand.map((h) => `<div class="mcard" data-pick="${h.uid}">${render(C(h.cardId), { lookup: C })}</div>`).join('')}</div>
        <div class="btns"><button data-mdo="keep">Keep</button><button class="ghost" data-mdo="mulligan">Mulligan</button></div>`;
      $('modal').hidden = false;
      box.onclick = (e) => {
        const pk = e.target.closest('[data-pick]');
        if (pk && need) {
          const u = pk.dataset.pick;
          ui.bottom = ui.bottom.includes(u) ? ui.bottom.filter((x) => x !== u) : [...ui.bottom, u];
          box.querySelectorAll('[data-pick]').forEach((x) => x.classList.toggle('sel', ui.bottom.includes(x.dataset.pick)));
        }
        const b = e.target.closest('[data-mdo]');
        if (!b) return;
        if (b.dataset.mdo === 'keep') act({ type: 'keep', bottom: ui.bottom });
        else act({ type: 'mulligan' });
      };
      return;
    }
    if (g.prompt && g.prompt.player === me()) {
      const pr = g.prompt;
      const key = 'prompt' + pr.title + pr.options.map((o) => o.uid).join();
      if (ui.modalKey === key) return;
      ui.modalKey = key;
      ui.promptPicks = [];
      const box = $('modalBox');
      box.innerHTML = `<h3>${esc(pr.title)}</h3>
        <p class="muted small">${pr.pickText || (pr.min === pr.max ? `Pick ${pr.min}.` : `Pick ${pr.min === 0 ? 'up to' : pr.min + '–'} ${pr.max}.`)}</p>
        <div class="modal-cards">${pr.options.map((o) => `<div class="mcard" data-pick="${o.uid}">${render(C(o.cardId), { lookup: C })}</div>`).join('')}</div>
        <div class="btns"><button data-mdo="ok">${esc(pr.confirmText || 'Confirm')}</button></div>`;
      $('modal').hidden = false;
      box.onclick = (e) => {
        const pk = e.target.closest('[data-pick]');
        if (pk) {
          const u = pk.dataset.pick;
          if (ui.promptPicks.includes(u)) ui.promptPicks = ui.promptPicks.filter((x) => x !== u);
          else if (pr.max === 1) ui.promptPicks = [u];
          else if (ui.promptPicks.length < pr.max) ui.promptPicks.push(u);
          box.querySelectorAll('[data-pick]').forEach((x) => x.classList.toggle('sel', ui.promptPicks.includes(x.dataset.pick)));
        }
        if (e.target.closest('[data-mdo]')) act({ type: 'prompt', picks: ui.promptPicks });
      };
      return;
    }
    if (ui.modalKey && !ui.modalKey.startsWith('menu')) closeModal();
  }

  function chooseMode(spec, done) {
    const box = $('modalBox');
    box.innerHTML = `<h3>Choose a mode</h3><div class="btns">${Object.keys(spec.modes).map((m) => `<button data-mode="${m}">${m[0].toUpperCase() + m.slice(1)} mode</button>`).join('')}<button class="ghost" data-mode="">Cancel</button></div>`;
    ui.modalKey = 'menu-mode';
    $('modal').hidden = false;
    box.onclick = (e) => {
      const b = e.target.closest('[data-mode]');
      if (!b) return;
      closeModal();
      if (!b.dataset.mode) return;
      done(b.dataset.mode);
    };
  }

  // ---------- targeting ----------
  // Asks the player for a target matching spec, then calls done(target).
  function target(spec, label, done) {
    hideMenu();
    if (!spec) return done(null);
    if (spec.type === 'mode') {
      return chooseMode(spec, (m) => {
        const sub = spec.modes[m];
        if (!sub) return done({ mode: m, target: null });
        target(sub, `${label} (${m} mode)`, (t) => done({ mode: m, target: t }));
      });
    }
    ui = { mode: 'target', spec, label, done, picks: [] };
    draw();
  }

  function finishTarget(t) {
    const done = ui.done;
    ui = { mode: null };
    draw();
    done(t);
  }

  function onTargetClick(el) {
    const s = ui.spec;
    const uid = el.dataset.uid;
    if (s.type === 'ce' || s.type === 'ceOrField') {
      const ce = el.closest('[data-ce]') || el.closest('[data-field]');
      if (ce && (ce.dataset.ce || (s.type === 'ceOrField' && ce.dataset.field))) return finishTarget(ce.dataset.ce || ce.dataset.field);
      return toast(s.type === 'ce' ? 'Click a Craft Essence (the gold tags under Servants).' : 'Click a Craft Essence tag or a Bounded Field.', true);
    }
    if (el.dataset.master) {
      if (s.type === 'servantOrMaster') return finishTarget('master');
      if (s.type === 'split' && s.master) { if (ui.picks.length < s.amount) ui.picks.push('master'); return afterPick(); }
      return toast('Pick a Servant.', true);
    }
    if (!uid) return;
    const isMine = meP().servants.some((x) => x.uid === uid);
    if (s.side === 'own' && !isMine) return toast('Pick one of your Servants.', true);
    if (s.side === 'enemy' && isMine) return toast('Pick an enemy Servant.', true);
    if (s.type === 'servant' || s.type === 'servantOrMaster') return finishTarget(uid);
    if (s.type === 'upTo') {
      ui.picks = ui.picks.includes(uid) ? ui.picks.filter((x) => x !== uid) : ui.picks.length < s.count ? [...ui.picks, uid] : ui.picks;
      return draw();
    }
    if (s.type === 'split') { if (ui.picks.length < s.amount) ui.picks.push(uid); return afterPick(); }
  }

  function afterPick() {
    if (ui.spec.type === 'split' && ui.picks.length >= ui.spec.amount) return finishTarget(ui.picks);
    draw();
  }

  // ---------- menus ----------
  function hideMenu() { $('menu').hidden = true; }

  function showMenu(x, y, items) {
    const m = $('menu');
    m.innerHTML = items.map((it, i) => it.header ? `<div class="mhead">${esc(it.header)}</div>` : `<button data-i="${i}" ${it.disabled ? 'disabled' : ''}>${esc(it.label)}${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</button>`).join('');
    m.hidden = false;
    const r = m.getBoundingClientRect();
    m.style.left = Math.min(x, innerWidth - r.width - 10) + 'px';
    m.style.top = Math.min(y, innerHeight - r.height - 10) + 'px';
    m.onclick = (e) => {
      const b = e.target.closest('[data-i]');
      if (!b) return;
      hideMenu();
      items[Number(b.dataset.i)].run();
    };
  }

  function servantMenu(s, x, y) {
    const g = G();
    const items = [{ header: s.name }];
    if (s.hasNP) {
      const card = C(s.cardId);
      items.push({
        label: `Fire NP — ${card.npName}`, sub: `${s.charges}/${s.npCost} charges${s.npUsed ? ' · used this turn' : ''}`,
        disabled: s.charges < s.npCost || s.npUsed,
        run: () => target(s.npTarget, `${card.npName}: choose a target`, (t) => act({ type: 'np', uid: s.uid, target: t })),
      });
    }
    if (s.ability) {
      items.push({
        label: s.ability.label, disabled: s.ability.exhaust && s.exhausted,
        run: () => target(s.ability.target, `${s.ability.label}: choose a target`, (t) => act({ type: 'ability', uid: s.uid, target: t })),
      });
    }
    const seals = meP().seals;
    items.push({ header: `Command Seals (${seals} left)` });
    items.push({ label: 'Restore', sub: 'Ready it; it can attack even if Manifesting', disabled: !seals, run: () => act({ type: 'seal', seal: 'restore', uid: s.uid }) });
    items.push({ label: 'Empower', sub: '+3 NP charges', disabled: !seals, run: () => act({ type: 'seal', seal: 'empower', uid: s.uid }) });
    items.push({ label: 'Preserve', sub: 'If it would be defeated this turn, it stays at 1 HP', disabled: !seals, run: () => act({ type: 'seal', seal: 'preserve', uid: s.uid }) });
    if (g.phase === 'over') return;
    showMenu(x, y, items);
  }

  function playHandCard(h) {
    const card = C(h.cardId);
    if (card.type === 'leyline') return act({ type: 'leyline', uid: h.uid });
    if (!h.payable) toast(`Not enough Prana for ${card.name} — trying anyway.`, true);
    const label = card.type === 'ce' || card.type === 'bond_ce' ? `Equip ${card.name}: click one of your Servants` : `${card.name}: choose a target`;
    target(h.target, label, (t) => act({ type: 'cast', uid: h.uid, target: t }));
  }

  // ---------- clicks ----------
  document.addEventListener('click', (e) => {
    if (!G()) return;
    if (!e.target.closest('#menu')) hideMenu();
    const g = G();

    const doBtn = e.target.closest('[data-do]');
    if (doBtn) {
      const d = doBtn.dataset.do;
      if (d === 'endTurn') act({ type: 'endTurn' });
      if (d === 'attack') { ui = { mode: 'attack', picked: meP().servants.filter((s) => s.canAttack).map((s) => s.uid) }; draw(); }
      if (d === 'confirmAttack') { const u = ui.picked; ui = { mode: null }; act({ type: 'attack', uids: u }); }
      if (d === 'confirmBlocks') { const b = ui.blocks; ui = { mode: null }; act({ type: 'block', blocks: b }); }
      if (d === 'clearBlocks') { ui.blocks = {}; ui.sel = null; draw(); }
      if (d === 'pass') act({ type: 'pass' });
      if (d === 'cancel') { ui = { mode: null }; draw(); }
      if (d === 'undoPick') { ui.picks.pop(); draw(); }
      if (d === 'confirmTarget') finishTarget(ui.picks);
      if (d === 'noTarget') finishTarget(null);
      if (d === 'rematch') socket.emit('rematch');
      return;
    }

    const skill = e.target.closest('[data-skill]');
    if (skill && skill.closest('#meArea') && !skill.disabled) {
      const sk = meP().mystic.skills[Number(skill.dataset.skill)];
      return target(sk.target, `${sk.name}: choose a target`, (t) => act({ type: 'mystic', skill: Number(skill.dataset.skill), target: t }));
    }

    if (ui.mode === 'target') {
      const el = e.target.closest('[data-uid],[data-master],[data-ce],[data-field]');
      if (el) onTargetClick(el.closest('[data-ce]') || el.closest('[data-field]') ? (el.closest('[data-ce]') || el.closest('[data-field]')) : el);
      return;
    }

    const sv = e.target.closest('.servant');
    if (ui.mode === 'attack' && sv) {
      const s = meP().servants.find((x) => x.uid === sv.dataset.uid);
      if (!s) return;
      if (!s.canAttack) return toast(`${s.name} can't attack right now.`, true);
      ui.picked = ui.picked.includes(s.uid) ? ui.picked.filter((x) => x !== s.uid) : [...ui.picked, s.uid];
      return draw();
    }
    if (ui.mode === 'block' && sv) {
      const uid = sv.dataset.uid;
      if (meP().servants.some((x) => x.uid === uid)) { ui.sel = ui.sel === uid ? null : uid; for (const k of Object.keys(ui.blocks)) if (ui.blocks[k] === uid) delete ui.blocks[k]; return draw(); }
      if (g.combat.attackers.includes(uid) && ui.sel) { ui.blocks[uid] = ui.sel; ui.sel = null; return draw(); }
      return;
    }
    if (sv && me() != null && meP().servants.some((x) => x.uid === sv.dataset.uid)) {
      const s = meP().servants.find((x) => x.uid === sv.dataset.uid);
      if (s.token) return toast('Soldier tokens have no NP or skills.');
      return servantMenu(s, e.clientX, e.clientY);
    }
    const hc = e.target.closest('[data-hand]');
    if (hc) {
      const h = meP().hand.find((x) => x.uid === hc.dataset.hand);
      if (h) playHandCard(h);
    }
  });

  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ui.mode) { ui = { mode: null }; hideMenu(); draw(); } });

  // ---------- hover preview ----------
  document.addEventListener('mouseover', (e) => {
    const el = e.target.closest('[data-card]');
    if (!el || !G()) return;
    let card = C(el.dataset.card);
    if (el.dataset.token) {
      const s = G().players.flatMap((p) => p.servants).find((x) => x.uid === el.dataset.uid);
      if (s && s.token) card = s.token;
    }
    $('bigPreview').innerHTML = render(card, { lookup: C });
  });

  (async function init() {
    const list = await (await fetch('/api/cards')).json();
    cards = Object.fromEntries(list.map((c) => [c.id, c]));
    if (state) draw();
  })();
})();
