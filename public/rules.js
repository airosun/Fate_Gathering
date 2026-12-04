// Shared rules: cost parsing, deck validation and the starter decks.
// Loaded by the server (require) and by the browser (window.FGRules).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FGRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const DECK_SIZE = 40;
  const COLOR_KEYS = ['buster', 'arts', 'quick'];

  // "3{A/B}" -> { generic: 3, symbols: ['A/B'] }
  function parseCost(cost) {
    const out = { generic: 0, symbols: [] };
    const parts = String(cost || '').match(/\{[^}]+\}|\d+/g) || [];
    for (const p of parts) {
      if (/^\d+$/.test(p)) out.generic += Number(p);
      else out.symbols.push(p.slice(1, -1).toUpperCase());
    }
    return out;
  }

  function manaValue(cost) {
    const c = parseCost(cost);
    return c.generic + c.symbols.length;
  }

  // Bond CEs have no printed cost in the editor; they cost 1 unless one is set.
  function effectiveCost(card) {
    if (card.type === 'bond_ce' && !card.cost) return '1';
    return card.cost || '';
  }

  function colorsOf(card) {
    const c = card.color || 'colorless';
    if (c === 'colorless') return [];
    return c.split('-').filter((x) => COLOR_KEYS.includes(x));
  }

  function maxCopies(card) {
    if (card.type === 'leyline') return card.id === 'leyline-chaldea-leyline' ? 2 : Infinity;
    if (card.type === 'bond_ce') return 1;
    if (card.type === 'servant') return { 1: 3, 2: 3, 3: 3, 4: 2, 5: 1 }[card.rarity] || 3;
    if (card.type === 'mystic_code') return 0;
    return 3;
  }

  // deck = { name, mystic, cards: { cardId: count } }
  function validateDeck(deck, cardMap) {
    const errors = [];
    if (!deck || typeof deck !== 'object') return { ok: false, errors: ['No deck'], total: 0, colors: [] };
    const mystic = cardMap[deck.mystic];
    if (!mystic || mystic.type !== 'mystic_code') errors.push('Pick a Mystic Code.');
    let total = 0;
    const colors = new Set();
    for (const [id, n] of Object.entries(deck.cards || {})) {
      const card = cardMap[id];
      if (!card) { errors.push(`Unknown card: ${id}`); continue; }
      if (!Number.isInteger(n) || n < 1) continue;
      total += n;
      const max = maxCopies(card);
      if (n > max) errors.push(max === 0 ? `${card.name} can't go in the 40.` : `${card.name}: max ${max} (you have ${n}).`);
      colorsOf(card).forEach((c) => colors.add(c));
    }
    if (total !== DECK_SIZE) errors.push(`Deck has ${total} cards; it needs exactly ${DECK_SIZE}.`);
    if (colors.size > 2) errors.push(`Deck uses ${colors.size} colors (${[...colors].join(', ')}); the limit is 2.`);
    return { ok: errors.length === 0, errors, total, colors: [...colors] };
  }

  const STARTER_DECKS = [
    {
      id: 'starter-combat', name: 'Chaldea Combat Uniform', mystic: 'mystic-chaldea-combat-uniform',
      blurb: 'Buster / Quick aggro. Attack every turn; Gandr clears the blocker in the way.',
      cards: {
        'servant-artoria-pendragon': 1, 'servant-iskandar': 1, 'servant-mordred': 1, 'servant-heracles': 2,
        'servant-medusa': 2, 'servant-spartacus': 2, 'servant-arash': 1, 'servant-william-shakespeare': 2,
        'servant-edward-teach': 2, 'servant-hassan-of-the-cursed-arm': 2,
        'ce-heaven-s-feel': 2, 'command_code-instinct': 2, 'spell-magecraft-gandr': 2, 'spell-golden-fruit': 1,
        'leyline-buster-leyline': 10, 'leyline-quick-leyline': 7,
      },
    },
    {
      id: 'starter-atlas', name: 'Atlas Academy Uniform', mystic: 'mystic-atlas-academy-uniform',
      blurb: 'Arts NP engine. Stall with Taunt, charge NPs fast, then fire them back to back.',
      cards: {
        "servant-jeanne-d-arc": 1, 'servant-emiya': 2, 'servant-medea': 2, 'servant-mash-kyrielight': 2,
        'servant-wolfgang-amadeus-mozart': 2, 'servant-hans-christian-andersen': 2, 'servant-mata-hari': 2,
        'servant-asterios': 2, 'servant-musashibou-benkei': 1,
        'ce-kaleidoscope': 1, 'ce-prisma-cosmos': 2, 'ce-formal-craft': 1, 'command_code-mana-transfer': 2, 'spell-saint-quartz': 1,
        'leyline-arts-leyline': 13, 'leyline-buster-leyline': 4,
      },
    },
    {
      id: 'starter-mage', name: "Mage's Association Uniform", mystic: 'mystic-mage-s-association-uniform',
      blurb: 'Quick tempo, good first deck. Cheap Servants, Evade, and Quick NPs to finish.',
      cards: {
        'servant-jack-the-ripper': 1, 'servant-astolfo': 2, 'servant-atalanta': 2, 'servant-cu-chulainn': 2,
        'servant-medusa': 1, 'servant-hassan-of-the-cursed-arm': 3, 'servant-sasaki-kojiro': 3, 'servant-phantom-of-the-opera': 2,
        'ce-imaginary-around': 2, 'ce-aerial-drive': 1, 'command_code-emergency-evasion': 2, 'spell-reinforcement': 2,
        'leyline-quick-leyline': 13, 'leyline-arts-leyline': 4,
      },
    },
  ];

  return { DECK_SIZE, parseCost, manaValue, effectiveCost, colorsOf, maxCopies, validateDeck, STARTER_DECKS };
});
