// Card effects for Set 1, keyed by card id.
// Stats, costs and names come from the card editor; what each card *does* lives here.
//
// Target specs (sent to the client so it knows what to ask for):
//   { type: 'servant', side: 'enemy'|'own'|'any', optional?, filter? }
//   { type: 'servantOrMaster', side: 'enemy' }      { type: 'upTo', count, side }
//   { type: 'split', amount, side: 'enemy', master } { type: 'ce' } / { type: 'ceOrField' }
//   { type: 'mode', modes: { name: spec|null } }

const ENEMY = { type: 'servant', side: 'enemy' };
const OWN = { type: 'servant', side: 'own' };
const ANY = { type: 'servant', side: 'any' };

const curHp = (g, t) => g.maxHp(t) - (t.damage || 0);

const filters = {
  atkLe3: (g, t) => g.atk(t) <= 3,
  hpLe3: (g, t) => curHp(g, t) <= 3,
  gaeBolg: (g, t, self) => curHp(g, t) <= (self && g.hasBond(self, 'bond-shooting-star-of-prophecy') ? 4 : 3),
  charmable: (g, t, self) => (self && g.hasBond(self, 'bond-priceless-jewels')) || g.atk(t) <= 3,
  quick: (g, t) => g.isColor(t, 'quick'),
};

const enemies = (g, s) => [...g.P(g.opp(g.ctrl(s))).servants];
const own = (g, p) => [...g.P(p).servants];
// Damage from an NP: the CE bonus is added once (first hit only for multi-hit NPs).
const np = (g, s, t, base, opts = {}) => g.damage(t, base + (opts.noBonus ? 0 : g.npBonus(s)), { source: s, ...opts });
const removeCE = (g, host, ce) => {
  host.ces.splice(host.ces.indexOf(ce), 1);
  g.P(ce.owner).throne.push({ uid: ce.uid, cardId: ce.cardId, owner: ce.owner });
};
const untilNext = (p) => ({ until: p });

const cards = {
  // ---------------- Buster ----------------
  'servant-artoria-pendragon': {
    np: {
      target: (g, s) => ({ type: 'split', amount: 5 + (s ? g.npBonus(s) : 0), side: 'enemy', master: true }),
      run(g, s, picks, p) {
        const tally = new Map();
        for (const x of picks) tally.set(x, (tally.get(x) || 0) + 1);
        for (const [x, n] of tally) {
          if (x === 'master') g.damageMaster(g.opp(p), n, 'Excalibur');
          else g.damage(x, n, { source: s });
        }
        if (g.hasBond(s, 'bond-crown-of-the-stars')) own(g, p).filter((x) => x !== s).forEach((x) => g.buff(x, 1, 0, 'eot'));
      },
    },
  },
  'servant-gilgamesh': {
    ability: {
      label: 'Gate of Babylon — pay 1: 1 damage', cost: '1', oncePerTurn: true, target: ANY,
      run(g, s, t) { g.damage(t, 1, { source: s }); },
    },
    np: { run(g, s) { for (const e of enemies(g, s)) np(g, s, e, 4, { pierce: true }); } },
  },
  'servant-iskandar': {
    np: { run(g, s, t, p) { for (let i = 0; i < 3; i++) g.makeToken(p, 2, 2, { haste: true }); g.log('Three Soldiers answer the call.'); } },
  },
  'servant-mordred': {
    np: {
      target: ENEMY,
      run(g, s, t) { const owner = g.ctrl(t); np(g, s, t, 6); g.damageMaster(owner, 2, 'Clarent Blood Arthur'); },
    },
  },
  'servant-heracles': {
    np: { target: ENEMY, run(g, s, t) { np(g, s, t, 2); np(g, s, t, 2, { noBonus: true }); np(g, s, t, 2, { noBonus: true }); } },
  },
  'servant-charles-henri-sanson': {
    np: { target: { ...ENEMY, filter: 'hpLe3', filterText: 'La Mort Espoir needs a Servant with 3 or less HP.' }, run(g, s, t) { g.destroy(t, { source: s }); } },
  },
  'servant-eric-bloodaxe': {
    np: { target: ENEMY, run(g, s, t) { np(g, s, t, 4); g.damage(s, 1, { pierce: true }); } },
  },
  'servant-edward-teach': {
    np: { run(g, s) { for (const e of enemies(g, s)) np(g, s, e, 2); } },
  },
  'servant-leonidas-i': {
    np: { run(g, s, t, p) { own(g, p).forEach((x) => g.buff(x, 0, 2, untilNext(p))); } },
  },
  'servant-arash': {
    np: {
      run(g, s, t, p) {
        for (const e of enemies(g, s)) np(g, s, e, 3);
        if (g.hasBond(s, 'bond-holy-devotion')) g.damageMaster(g.opp(p), 2, 'Stella');
        g.destroy(s, { noGuts: true });
      },
    },
  },
  'servant-spartacus': {
    np: { target: ENEMY, run(g, s, t) { np(g, s, t, g.atk(s)); } },
  },
  'servant-william-shakespeare': {
    onSummonTarget: { ...ANY, optional: true },
    onSummon(g, s, t) { if (t) { g.gainCharge(t, 1); g.log(`${g.card(t).name} gains 1 NP charge.`); } },
    np: { target: ENEMY, run(g, s, t) { g.stun(t); np(g, s, t, 2); } },
  },

  // ---------------- Arts ----------------
  "servant-jeanne-d-arc": {
    np: {
      run(g, s, t, p) {
        for (const x of own(g, p)) {
          x.invincible = (x.invincible || 0) + 1;
          x.mods = (x.mods || []).filter((m) => !m.debuff);
          x.stunUntil = null;
        }
      },
    },
  },
  'servant-emiya': {
    np: {
      target: { type: 'mode', modes: { arts: null, buster: ENEMY } },
      run(g, s, t, p) {
        if (t.mode === 'arts') {
          const foes = enemies(g, s);
          for (const e of foes) np(g, s, e, 1);
          g.settle();
          const dead = foes.filter((e) => !g.findServant(e.uid)).length;
          if (dead) g.draw(p, dead);
        } else {
          const ces = own(g, p).reduce((n, x) => n + (x.ces || []).length, 0);
          np(g, s, t.target, 4 + ces);
        }
      },
    },
  },
  'servant-medea': {
    onSummon(g, s, t, p) { g.draw(p, 1); },
    ability: {
      label: 'Pay 1, exhaust: remove a CE', cost: '1', exhaust: true, target: { type: 'ce' },
      run(g, s, t) { removeCE(g, t.host, t.ce); g.log(`${g.C(t.ce.cardId).name} is removed.`); },
    },
    np: {
      target: { type: 'ceOrField' },
      run(g, s, t, p) {
        if (t.kind === 'ce') { removeCE(g, t.host, t.ce); g.log(`Rule Breaker destroys ${g.C(t.ce.cardId).name}.`); }
        else {
          const pl = g.P(t.owner);
          pl.fields.splice(pl.fields.indexOf(t.field), 1);
          pl.throne.push(t.field);
          g.log(`Rule Breaker destroys ${g.C(t.field.cardId).name}.`);
        }
        if (g.hasBond(s, 'bond-hecate-s-staff')) g.draw(p, 1);
      },
    },
  },
  'servant-mash-kyrielight': {
    np: {
      run(g, s, t, p) {
        const bond = g.hasBond(s, 'bond-the-back-of-the-venerated-cross');
        for (const x of own(g, p)) {
          x.invincible = (x.invincible || 0) + 1;
          if (bond) g.buff(x, 0, 1, untilNext(p));
        }
      },
    },
  },
  'servant-georgios': {
    np: { target: ENEMY, run(g, s, t) { np(g, s, t, g.hasKw(t, 'Riding') ? 6 : 3); } },
  },
  'servant-musashibou-benkei': {
    np: { target: ENEMY, run(g, s, t) { g.stun(t); } },
  },
  'servant-hans-christian-andersen': {
    ability: {
      label: 'Exhaust: draw, then discard', exhaust: true,
      run(g, s, t, p) {
        g.draw(p, 1);
        const pl = g.P(p);
        if (!pl.hand.length) return;
        g.setPrompt(p, 'Andersen: discard a card.', pl.hand, 1, 1, (gg, picked) => {
          for (const c of picked) { pl.hand.splice(pl.hand.indexOf(c), 1); pl.throne.push(c); }
        });
      },
    },
    np: { run(g, s, t, p) { for (const x of own(g, p)) { g.gainCharge(x, 1); g.buff(x, 0, 1, untilNext(p)); } } },
  },
  'servant-phantom-of-the-opera': {
    np: { run(g, s) { for (const e of enemies(g, s)) { np(g, s, e, 2); g.buff(e, -1, 0, 'eot', true); } } },
  },
  'servant-caligula': {
    np: { run(g, s) { for (const e of enemies(g, s)) if (g.atk(e) <= 2) g.stun(e); } },
  },
  'servant-wolfgang-amadeus-mozart': {
    onSummonTarget: { ...ANY, optional: true },
    onSummon(g, s, t) { if (t) { g.gainCharge(t, 1); g.log(`${g.card(t).name} gains 1 NP charge.`); } },
    np: {
      run(g, s, t, p) {
        for (const e of enemies(g, s)) g.buff(e, -1, 0, untilNext(p), true);
        if (g.hasBond(s, 'bond-haydn-quartets')) g.draw(p, 1);
      },
    },
  },
  'servant-mata-hari': {
    ability: {
      label: 'Exhaust: an enemy gets −1 ATK', exhaust: true, target: ENEMY,
      run(g, s, t) { g.buff(t, -1, 0, 'eot', true); },
    },
    np: {
      target: { ...ENEMY, filter: 'charmable', filterText: 'Mata Hari can only Charm a Servant with 3 or less ATK.' },
      run(g, s, t, p) {
        const from = g.ctrl(t);
        const fp = g.P(from);
        fp.servants.splice(fp.servants.indexOf(t), 1);
        g.P(p).servants.push(t);
        t.charmedFrom = from;
        t.exhausted = false;
        t.haste = true;
        g.log(`${g.card(t).name} is Charmed until end of turn.`);
      },
    },
  },
  'servant-asterios': {
    np: { run(g, s, t, p) { for (const e of enemies(g, s)) g.buff(e, -2, 0, untilNext(p), true); } },
  },

  // ---------------- Quick ----------------
  'servant-jack-the-ripper': {
    np: { target: ENEMY, run(g, s, t) { np(g, s, t, 5, { ignoreDefense: true }); } },
  },
  'servant-astolfo': {
    np: { target: { type: 'upTo', count: 2, side: 'enemy' }, run(g, s, list) { list.forEach((x) => g.stun(x)); } },
  },
  'servant-atalanta': {
    np: { run(g, s) { const n = g.hasBond(s, 'bond-the-golden-apple') ? 3 : 2; for (const e of enemies(g, s)) np(g, s, e, n); } },
  },
  'servant-medusa': {
    onSummonTarget: { ...ENEMY, optional: true, filter: 'atkLe3', filterText: 'Medusa can only Stun a Servant with 3 or less ATK.' },
    onSummon(g, s, t) { if (t) g.stun(t); },
    np: {
      target: { type: 'servantOrMaster', side: 'enemy' },
      run(g, s, t, p) { if (t === 'master') g.damageMaster(g.opp(p), 4 + g.npBonus(s), 'Bellerophon'); else np(g, s, t, 4); },
    },
  },
  'servant-cu-chulainn': {
    np: { target: { ...ENEMY, filter: 'gaeBolg', filterText: 'Gae Bolg needs a Servant with low enough HP.' }, run(g, s, t) { g.destroy(t, { source: s, noGuts: true }); } },
  },
  'servant-hassan-of-the-cursed-arm': {
    np: { target: ENEMY, run(g, s, t) { np(g, s, t, 3, { noGuts: g.hasBond(s, 'bond-shaytan-s-arm') }); } },
  },
  'servant-sasaki-kojiro': {
    np: { target: ENEMY, run(g, s, t) { np(g, s, t, 1, { pierce: true }); np(g, s, t, 1, { pierce: true, noBonus: true }); np(g, s, t, 1, { pierce: true, noBonus: true }); } },
  },

  // ---------------- Command Codes ----------------
  'command_code-emergency-evasion': { target: ANY, run(g, p, t) { t.evade = (t.evade || 0) + 1; } },
  'command_code-mana-transfer': { target: ANY, run(g, p, t) { g.gainCharge(t, 1); g.draw(p, 1); } },
  'command_code-instinct': { target: ANY, run(g, p, t) { g.buff(t, 2, 0, 'eot'); } },
  'command_code-battle-continuation': { target: ANY, run(g, p, t) { t.tempGuts = (t.tempGuts || 0) + 1; } },
  'command_code-defense-up': { target: ANY, run(g, p, t) { g.buff(t, 0, 3, 'eot'); } },
  'command_code-disenchant': { target: { type: 'ce' }, run(g, p, t) { removeCE(g, t.host, t.ce); } },

  // ---------------- Spells ----------------
  'spell-summoning-circle': {
    run(g, p) {
      const pl = g.P(p);
      const opts = pl.deck.filter((c) => g.C(c.cardId).type === 'servant' && (Number(g.C(c.cardId).rarity) || 0) <= 3);
      if (!opts.length) { g.log('No 3★ or lower Servants left in the deck.'); return; }
      g.setPrompt(p, 'Summoning Circle: pick a 3★ or lower Servant.', opts, 0, 1, (gg, picked) => {
        for (const c of picked) { pl.deck.splice(pl.deck.indexOf(c), 1); pl.hand.push(c); gg.log(`${pl.name} reveals ${gg.C(c.cardId).name}.`); }
        for (let i = pl.deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pl.deck[i], pl.deck[j]] = [pl.deck[j], pl.deck[i]]; }
      });
    },
  },
  'spell-saint-quartz': { run(g, p) { g.draw(p, 2); } },
  'spell-holy-grail': { target: OWN, run(g, p, t) { g.buff(t, 2, 2, null); } },
  'spell-golden-fruit': { run(g, p) { g.P(p).floating += 3; } },
  'spell-magecraft-gandr': { target: ANY, run(g, p, t) { g.damage(t, 3); } },
  'spell-reinforcement': { target: ANY, run(g, p, t) { g.buff(t, 1, 0, 'eot'); t.haste = true; } },
};

// Mystic Code skills, keyed "mysticId:skillIndex"
const mystic = {
  'mystic-chaldea-combat-uniform:0': { run(g, p) { g.P(p).attackOrderTurn = g.turn; } },
  'mystic-chaldea-combat-uniform:1': { target: ENEMY, run(g, p, t) { g.stun(t); } },
  'mystic-chaldea-combat-uniform:2': {
    target: OWN,
    run(g, p, t) {
      const pl = g.P(p);
      const mv = g.card(t).token ? 0 : require('../public/rules').manaValue(g.C(t.cardId).cost);
      pl.servants.splice(pl.servants.indexOf(t), 1);
      for (const ce of t.ces || []) g.P(ce.owner).throne.push({ uid: ce.uid, cardId: ce.cardId, owner: ce.owner });
      if (!t.token) {
        const home = g.P(t.owner);
        home.hand.push({ uid: t.uid, cardId: t.cardId, owner: t.owner });
      }
      g.log(`${g.card(t).name} returns to the hand.`);
      const R = require('../public/rules');
      const opts = pl.hand.filter((c) => g.C(c.cardId).type === 'servant' && R.manaValue(g.C(c.cardId).cost) <= mv);
      if (!opts.length) return;
      g.setPrompt(p, `Order Change: put a Servant with cost ${mv} or less into play.`, opts, 0, 1, (gg, picked) => {
        for (const c of picked) {
          pl.hand.splice(pl.hand.indexOf(c), 1);
          gg.summon(p, c, { haste: true });
          gg.log(`${gg.C(c.cardId).name} switches in.`);
        }
      });
    },
  },
  'mystic-atlas-academy-uniform:0': { target: OWN, run(g, p, t) { g.gainCharge(t, 2); } },
  'mystic-atlas-academy-uniform:1': { target: OWN, run(g, p, t) { g.buff(t, 0, 2, 'eot'); } },
  'mystic-atlas-academy-uniform:2': {
    run(g, p) {
      g.draw(p, 1);
      const pl = g.P(p);
      if (!pl.hand.length) return;
      g.setPrompt(p, 'Insight: put a card from your hand on the bottom of your deck.', pl.hand, 1, 1, (gg, picked) => {
        for (const c of picked) { pl.hand.splice(pl.hand.indexOf(c), 1); pl.deck.push(c); }
      });
    },
  },
  "mystic-mage-s-association-uniform:0": { run(g, p) { g.healMaster(p, 3); } },
  "mystic-mage-s-association-uniform:1": { target: OWN, run(g, p, t) { t.evade = (t.evade || 0) + 1; } },
  "mystic-mage-s-association-uniform:2": {
    target: { ...OWN, filter: 'quick', filterText: 'Pick a Quick Servant.' },
    run(g, p, t) { g.gainCharge(t, 1); t.haste = true; },
  },
};

function spec(x, g, s, p) {
  if (!x) return null;
  return typeof x === 'function' ? x(g, s, p) : x;
}

const alwaysHaste = (id) => id === 'servant-atalanta';

module.exports = { cards, mystic, filters, spec, alwaysHaste };
