(function () {
  const R = window.FGRules;
  const { render, esc, TYPE_LABEL } = window.FGCard;
  const $ = (id) => document.getElementById(id);
  const KEY = 'fgDecks';

  let cards = [];
  let cardMap = {};
  let decks = [];
  let deck = null; // working copy

  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
  const store = () => localStorage.setItem(KEY, JSON.stringify(decks));
  const uid = () => 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const clone = (x) => JSON.parse(JSON.stringify(x));

  function toast(msg, isErr) {
    const t = $('toast');
    t.textContent = msg;
    t.className = 'toast' + (isErr ? ' err' : '');
    t.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => (t.hidden = true), 2600);
  }

  function count() { return Object.values(deck.cards).reduce((a, b) => a + b, 0); }

  function add(id, n = 1) {
    const c = cardMap[id];
    if (!c || c.type === 'mystic_code') return;
    const cur = deck.cards[id] || 0;
    const max = R.maxCopies(c);
    if (n > 0 && cur >= max) return toast(`${c.name}: max ${max} per deck.`, true);
    const next = Math.max(0, cur + n);
    if (next) deck.cards[id] = next; else delete deck.cards[id];
    renderAll();
  }

  // ---------- pool ----------
  function deckColors() {
    const set = new Set();
    for (const id of Object.keys(deck.cards)) R.colorsOf(cardMap[id] || {}).forEach((c) => set.add(c));
    return set;
  }

  function renderPool() {
    const q = $('search').value.trim().toLowerCase();
    const type = $('fType').value, color = $('fColor').value, fits = $('fFits').checked;
    const dc = deckColors();
    const list = cards.filter((c) => c.type !== 'mystic_code' &&
      (!type || c.type === type) &&
      (!color || (color === 'colorless' ? c.color === 'colorless' : (c.color || '').includes(color))) &&
      (!fits || dc.size < 2 || R.colorsOf(c).every((x) => dc.has(x))) &&
      (!q || JSON.stringify([c.name, c.text, c.npName, c.npEffect, c.keywords, c.class]).toLowerCase().includes(q)));
    $('poolGrid').innerHTML = list.map((c) => {
      const n = deck.cards[c.id] || 0;
      const max = R.maxCopies(c);
      return `<div class="pool-card ${n ? 'in' : ''}" data-id="${esc(c.id)}">
        ${render(c, { lookup: (id) => cardMap[id] })}
        <span class="count">${n}${max !== Infinity ? '/' + max : ''}</span>
      </div>`;
    }).join('') || '<p class="muted">No cards match.</p>';
  }

  // ---------- deck list ----------
  function renderList() {
    const v = R.validateDeck(deck, cardMap);
    const total = count();
    const colors = [...deckColors()];
    $('status').innerHTML = `
      <div class="total ${total === R.DECK_SIZE ? 'ok' : ''}">${total} / ${R.DECK_SIZE}</div>
      <div class="colors">${colors.length ? colors.map((c) => `<span class="dot ${c}"></span>${c}`).join(' ') : '<span class="muted">No colors yet</span>'}</div>
      ${v.ok ? '<div class="valid">✓ Legal deck</div>' : `<ul class="errors">${v.errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>`}`;

    // mana curve of non-Leyline cards
    const curve = {};
    for (const [id, n] of Object.entries(deck.cards)) {
      const c = cardMap[id];
      if (!c || c.type === 'leyline') continue;
      const mv = Math.min(6, R.manaValue(R.effectiveCost(c)));
      curve[mv] = (curve[mv] || 0) + n;
    }
    const peak = Math.max(1, ...Object.values(curve));
    $('curve').innerHTML = `<div class="curve-title">Cost curve</div><div class="bars">${[0, 1, 2, 3, 4, 5, 6].map((mv) =>
      `<div class="bar"><div class="fill" style="height:${((curve[mv] || 0) / peak) * 100}%"></div><span>${curve[mv] || 0}</span><b>${mv === 6 ? '6+' : mv}</b></div>`).join('')}</div>`;

    const groups = {};
    for (const [id, n] of Object.entries(deck.cards)) {
      const c = cardMap[id];
      if (!c) continue;
      (groups[c.type] = groups[c.type] || []).push([c, n]);
    }
    const order = ['servant', 'bond_ce', 'ce', 'command_code', 'spell', 'bounded_field', 'leyline'];
    let h = '';
    for (const t of order) {
      const g = groups[t];
      if (!g) continue;
      g.sort((a, b) => R.manaValue(R.effectiveCost(a[0])) - R.manaValue(R.effectiveCost(b[0])) || a[0].name.localeCompare(b[0].name));
      h += `<h4>${esc(TYPE_LABEL[t])}s <span class="muted">${g.reduce((a, [, n]) => a + n, 0)}</span></h4>`;
      h += g.map(([c, n]) => `<div class="row-card" data-id="${esc(c.id)}">
        <span class="dot ${esc(c.color)}"></span>
        <span class="nm">${esc(c.name)}</span>
        <span class="cost">${esc(R.effectiveCost(c))}</span>
        <button class="mini" data-dec="${esc(c.id)}">−</button><b>${n}</b><button class="mini" data-inc="${esc(c.id)}">+</button>
      </div>`).join('');
    }
    if (!groups.leyline) h += '<h4>Leylines</h4>';
    h += `<div class="ley-add">Add Leylines:
      <button class="mini wide" data-inc="leyline-buster-leyline">+ Buster</button>
      <button class="mini wide" data-inc="leyline-arts-leyline">+ Arts</button>
      <button class="mini wide" data-inc="leyline-quick-leyline">+ Quick</button></div>`;
    $('list').innerHTML = h;
  }

  function renderMystic() {
    const mcs = cards.filter((c) => c.type === 'mystic_code');
    $('mysticPick').innerHTML = mcs.map((m) => `<option value="${esc(m.id)}" ${deck.mystic === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('');
    if (!deck.mystic && mcs[0]) deck.mystic = mcs[0].id;
    const m = cardMap[deck.mystic];
    $('mysticInfo').innerHTML = m ? (m.skills || []).map((s) => `<div><b>${esc(s.name)}</b> <span class="muted">CD ${esc(s.cooldown)}</span> — ${esc(s.effect)}</div>`).join('') : '';
  }

  function renderDeckPick() {
    $('deckPick').innerHTML = decks.map((d) => `<option value="${esc(d.id)}" ${deck.id === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('') +
      (decks.some((d) => d.id === deck.id) ? '' : `<option value="${esc(deck.id)}" selected>${esc(deck.name)} (unsaved)</option>`);
    $('deckName').value = deck.name;
  }

  function renderAll() {
    renderDeckPick();
    renderMystic();
    renderList();
    renderPool();
  }

  // ---------- deck management ----------
  function fromStarter(id) {
    const s = R.STARTER_DECKS.find((d) => d.id === id);
    return { id: uid(), name: s.name + ' (custom)', mystic: s.mystic, cards: clone(s.cards) };
  }

  function select(id) {
    const d = decks.find((x) => x.id === id);
    if (d) deck = clone(d);
    renderAll();
  }

  $('poolGrid').addEventListener('click', (e) => { const el = e.target.closest('.pool-card'); if (el) add(el.dataset.id, 1); });
  $('poolGrid').addEventListener('contextmenu', (e) => { const el = e.target.closest('.pool-card'); if (el) { e.preventDefault(); add(el.dataset.id, -1); } });
  $('list').addEventListener('click', (e) => {
    const t = e.target;
    if (t.dataset.inc) add(t.dataset.inc, 1);
    if (t.dataset.dec) add(t.dataset.dec, -1);
  });
  ['search', 'fType', 'fColor', 'fFits'].forEach((id) => $(id).addEventListener('input', renderPool));
  $('mysticPick').addEventListener('change', (e) => { deck.mystic = e.target.value; renderAll(); });
  $('deckName').addEventListener('input', (e) => { deck.name = e.target.value; });
  $('deckPick').addEventListener('change', (e) => select(e.target.value));
  $('fromStarter').addEventListener('change', (e) => {
    if (!e.target.value) return;
    deck = fromStarter(e.target.value);
    e.target.value = '';
    renderAll();
    toast('Loaded a copy of the starter deck — tweak it and Save.');
  });

  $('saveDeck').addEventListener('click', () => {
    deck.name = deck.name.trim() || 'Untitled deck';
    const i = decks.findIndex((d) => d.id === deck.id);
    if (i >= 0) decks[i] = clone(deck); else decks.push(clone(deck));
    store();
    renderAll();
    const v = R.validateDeck(deck, cardMap);
    toast(v.ok ? 'Saved — this deck is ready to play.' : 'Saved. It isn\'t legal yet, so it can\'t be used in a game.');
  });
  $('newDeck').addEventListener('click', () => { deck = { id: uid(), name: 'New deck', mystic: deck.mystic, cards: {} }; renderAll(); });
  $('dupDeck').addEventListener('click', () => { deck = { ...clone(deck), id: uid(), name: deck.name + ' (copy)' }; renderAll(); });
  $('deleteDeck').addEventListener('click', () => {
    if (!decks.some((d) => d.id === deck.id)) { deck = fromStarter(R.STARTER_DECKS[0].id); return renderAll(); }
    if (!confirm(`Delete “${deck.name}”?`)) return;
    decks = decks.filter((d) => d.id !== deck.id);
    store();
    deck = decks[0] ? clone(decks[0]) : fromStarter(R.STARTER_DECKS[0].id);
    renderAll();
  });
  $('exportDeck').addEventListener('click', async () => {
    const code = btoa(unescape(encodeURIComponent(JSON.stringify({ name: deck.name, mystic: deck.mystic, cards: deck.cards }))));
    try { await navigator.clipboard.writeText(code); toast('Deck code copied to the clipboard.'); }
    catch { prompt('Copy this deck code:', code); }
  });
  $('importDeck').addEventListener('click', () => {
    const code = prompt('Paste a deck code:');
    if (!code) return;
    try {
      const d = JSON.parse(decodeURIComponent(escape(atob(code.trim()))));
      deck = { id: uid(), name: d.name || 'Imported deck', mystic: d.mystic, cards: d.cards || {} };
      renderAll();
      toast('Imported — press Save to keep it.');
    } catch { toast('That deck code could not be read.', true); }
  });

  // hover preview
  const pv = $('preview');
  document.addEventListener('mouseover', (e) => {
    const el = e.target.closest('.row-card');
    if (!el) { pv.hidden = true; return; }
    const c = cardMap[el.dataset.id];
    if (!c) return;
    pv.innerHTML = render(c, { lookup: (id) => cardMap[id] });
    pv.hidden = false;
  });

  window.addEventListener('beforeunload', (e) => {
    const saved = decks.find((d) => d.id === deck.id);
    if (!saved || JSON.stringify(saved) !== JSON.stringify(deck)) { e.preventDefault(); e.returnValue = ''; }
  });

  (async function init() {
    cards = await (await fetch('/api/cards')).json();
    cardMap = Object.fromEntries(cards.map((c) => [c.id, c]));
    decks = load();
    $('fromStarter').innerHTML += R.STARTER_DECKS.map((d) => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('');
    const params = new URLSearchParams(location.search);
    if (params.get('from')) deck = fromStarter(params.get('from'));
    else if (params.get('deck') && decks.find((d) => d.id === params.get('deck'))) deck = clone(decks.find((d) => d.id === params.get('deck')));
    else deck = decks[0] ? clone(decks[0]) : fromStarter(R.STARTER_DECKS[0].id);
    renderAll();
  })();
})();
