// CPU opponent. Each call to takeAction() makes exactly one legal move for the CPU's seat.
// It builds a ranked list of candidate actions and tries them in order; the engine rejects
// illegal ones (GameError) without changing the game, so the first one that succeeds is played.
const R = require('../public/rules');
const EFFECTS = require('./effects');
const { GameError } = require('./engine');

// Cards whose "any Servant" target should hit an enemy rather than help a friend.
const HARMFUL_ANY = new Set(['spell-magecraft-gandr', 'servant-gilgamesh']);
// NPs worth saving for the opponent's attack (fired as the defender during battle).
const DEFENSIVE_NP = new Set(['servant-jeanne-d-arc', 'servant-mash-kyrielight', 'servant-leonidas-i']);

const curHp = (g, s) => g.maxHp(s) - (s.damage || 0);
const value = (g, s) => g.atk(s) * 2 + curHp(g, s) + (s.token ? 0 : 2) + (s.charges || 0);

function needsAction(g, me) {
  if (g.winner !== null) return false;
  if (g.phase === 'mulligan') return !g.P(me).kept;
  if (g.prompt) return g.prompt.player === me;
  if (g.phase === 'block') return g.active !== me;
  if (g.phase === 'window') return g.combat && g.combat.priority === me;
  return g.active === me && (g.phase === 'main1' || g.phase === 'main2');
}

// ---------- targeting ----------
function targetsFor(g, me, spec, intent, self) {
  if (!spec) return [null];
  const mine = g.P(me).servants;
  const foes = g.P(g.opp(me)).servants;
  const byValue = (list) => [...list].sort((a, b) => value(g, b) - value(g, a));
  const out = [];
  switch (spec.type) {
    case 'servant': {
      let pool = spec.side === 'own' ? mine : spec.side === 'enemy' ? foes : intent === 'harm' ? foes : mine;
      if (spec.notSelf && self) pool = pool.filter((x) => x !== self);
      byValue(pool).forEach((s) => out.push(s.uid));
      if (spec.optional) out.push(null);
      break;
    }
    case 'servantOrMaster': {
      const kill = byValue(foes).filter((s) => curHp(g, s) <= 4 + (self ? g.npBonus(self) : 0));
      kill.forEach((s) => out.push(s.uid));
      out.push('master');
      byValue(foes).forEach((s) => out.push(s.uid));
      break;
    }
    case 'upTo':
      out.push(byValue(foes).slice(0, spec.count).map((s) => s.uid));
      break;
    case 'split': {
      // kill what we can, cheapest first, then send the rest at the Master
      let left = spec.amount;
      const picks = [];
      for (const s of [...foes].sort((a, b) => curHp(g, a) - curHp(g, b))) {
        const need = curHp(g, s);
        if (need <= left && !s.invincible) { for (let i = 0; i < need; i++) picks.push(s.uid); left -= need; }
      }
      for (let i = 0; i < left; i++) picks.push('master');
      out.push(picks);
      break;
    }
    case 'ce': case 'ceOrField': {
      for (const s of foes) for (const ce of s.ces || []) out.push(ce.uid);
      if (spec.type === 'ceOrField') for (const f of g.P(g.opp(me)).fields) out.push(f.uid);
      break;
    }
    case 'mode': {
      const weak = foes.filter((s) => curHp(g, s) <= 1 + (self ? g.npBonus(self) : 0)).length;
      const order = weak >= 2 ? ['arts', 'buster'] : ['buster', 'arts'];
      for (const m of order) for (const t of targetsFor(g, me, spec.modes[m], 'harm', self)) out.push({ mode: m, target: t });
      break;
    }
    default: out.push(null);
  }
  return out;
}

function specIntent(spec, id) {
  if (!spec) return 'none';
  if (spec.side === 'enemy' || ['servantOrMaster', 'split', 'upTo', 'ce', 'ceOrField', 'mode'].includes(spec.type)) return 'harm';
  if (spec.side === 'any') return HARMFUL_ANY.has(id) ? 'harm' : 'help';
  return 'help';
}

// ---------- candidate generation ----------
function leylineCandidates(g, me) {
  const pl = g.P(me);
  if (pl.landPlayed) return [];
  // prefer the color the hand needs most
  const need = { B: 0, A: 0, Q: 0 };
  for (const c of pl.hand) for (const sym of R.parseCost(R.effectiveCost(g.C(c.cardId))).symbols) for (const x of sym.split('/')) need[x] = (need[x] || 0) + 1;
  const have = { B: 0, A: 0, Q: 0 };
  const col = { 'leyline-buster-leyline': 'B', 'leyline-arts-leyline': 'A', 'leyline-quick-leyline': 'Q' };
  for (const l of pl.leylines) if (col[l.cardId]) have[col[l.cardId]]++;
  return pl.hand.filter((c) => g.C(c.cardId).type === 'leyline')
    .sort((a, b) => {
      const score = (c) => (col[c.cardId] ? need[col[c.cardId]] - have[col[c.cardId]] : 0.5);
      return score(b) - score(a);
    })
    .map((c) => ({ type: 'leyline', uid: c.uid }));
}

function castCandidates(g, me, fastOnly) {
  const pl = g.P(me);
  const out = [];
  const hand = [...pl.hand].filter((c) => g.C(c.cardId).type !== 'leyline')
    .sort((a, b) => R.manaValue(R.effectiveCost(g.C(b.cardId))) - R.manaValue(R.effectiveCost(g.C(a.cardId))));
  for (const c of hand) {
    const card = g.C(c.cardId);
    if (fastOnly && card.type !== 'command_code') continue;
    if (!g.pay(me, R.effectiveCost(card), true)) continue;
    const fx = EFFECTS.cards[c.cardId] || {};
    if (card.type === 'ce' || card.type === 'bond_ce') {
      const hosts = pl.servants.filter((s) => !s.token && (card.type === 'ce' || s.cardId === card.servant))
        .sort((a, b) => value(g, b) - value(g, a));
      for (const h of hosts) out.push({ type: 'cast', uid: c.uid, target: h.uid });
      continue;
    }
    if (card.type === 'servant') {
      const spec = EFFECTS.spec(fx.onSummonTarget, g, null, me);
      for (const t of targetsFor(g, me, spec, specIntent(spec, c.cardId))) out.push({ type: 'cast', uid: c.uid, target: t });
      continue;
    }
    // Spells / Command Codes / Bounded Fields: skip ones with nothing useful to do
    if (c.cardId === 'spell-golden-fruit') {
      const rest = pl.hand.filter((x) => x !== c && g.C(x.cardId).type !== 'leyline');
      const avail = g.availablePrana(me) - 1 + 3;
      if (!rest.some((x) => R.manaValue(R.effectiveCost(g.C(x.cardId))) <= avail && !g.pay(me, R.effectiveCost(g.C(x.cardId)), true))) continue;
    }
    if (card.type === 'command_code' && !fastOnly && c.cardId !== 'command_code-mana-transfer' && c.cardId !== 'command_code-disenchant') continue; // keep tricks for battle
    const spec = EFFECTS.spec(fx.target, g, null, me);
    const intent = specIntent(spec, c.cardId);
    if (intent === 'help' && !pl.servants.length) continue;
    for (const t of targetsFor(g, me, spec, intent)) out.push({ type: 'cast', uid: c.uid, target: t });
  }
  return out;
}

function npCandidates(g, me, defending) {
  const out = [];
  const foes = g.P(g.opp(me)).servants;
  for (const s of g.P(me).servants) {
    if (s.token || s.npTurn === g.turn) continue;
    const fx = EFFECTS.cards[s.cardId];
    if (!fx || !fx.np) continue;
    if ((s.charges || 0) < g.npCost(s)) continue;
    if (DEFENSIVE_NP.has(s.cardId) !== !!defending) continue;
    if (s.cardId === 'servant-arash' && foes.length < 2 && !g.hasBond(s, 'bond-holy-devotion')) continue;
    const spec = EFFECTS.spec(fx.np.target, g, s, me);
    const intent = specIntent(spec, s.cardId);
    if (!spec && ['servant-edward-teach', 'servant-gilgamesh', 'servant-phantom-of-the-opera', 'servant-atalanta', 'servant-caligula', 'servant-asterios', 'servant-wolfgang-amadeus-mozart'].includes(s.cardId) && !foes.length) continue;
    for (const t of targetsFor(g, me, spec, intent, s)) out.push({ type: 'np', uid: s.uid, target: t });
  }
  return out;
}

function abilityCandidates(g, me) {
  const out = [];
  for (const s of g.P(me).servants) {
    const ab = (EFFECTS.cards[s.cardId] || {}).ability;
    if (!ab || s.abilityTurn === g.turn) continue;
    if (ab.exhaust && (s.exhausted || (g.phase === 'main1' && g.canAttack(s)))) continue; // don't tap attackers before battle
    if (s.cardId === 'servant-hans-christian-andersen' && g.P(me).hand.length > 5) continue;
    const spec = EFFECTS.spec(ab.target, g, s, me);
    for (const t of targetsFor(g, me, spec, specIntent(spec, s.cardId), s)) out.push({ type: 'ability', uid: s.uid, target: t });
  }
  return out;
}

function mysticCandidates(g, me) {
  const pl = g.P(me);
  const out = [];
  const mc = g.C(pl.mystic.id);
  (mc.skills || []).forEach((sk, i) => {
    if (pl.mystic.cooldowns[i] > 0) return;
    const fx = EFFECTS.mystic[pl.mystic.id + ':' + i];
    if (!fx) return;
    const key = pl.mystic.id + ':' + i;
    // only use skills when they do something now
    if (key.endsWith('combat-uniform:0') && !pl.servants.some((s) => g.canAttack(s))) return;
    if (key.endsWith('combat-uniform:2')) return; // Order Change: too situational for the CPU
    if (key.includes('mage-s-association-uniform:0') && pl.hp > 14) return;
    if (key.includes('atlas-academy-uniform:1')) return; // Reinforce: only useful mid-battle
    const spec = EFFECTS.spec(fx.target, g, null, me);
    const intent = spec && spec.side === 'enemy' ? 'harm' : 'help';
    if (spec && intent === 'help' && !pl.servants.length) return;
    if (spec && intent === 'harm' && !g.P(g.opp(me)).servants.length) return;
    for (const t of targetsFor(g, me, spec, intent)) out.push({ type: 'mystic', skill: i, target: t });
  });
  return out;
}

// ---------- combat decisions ----------
function chooseAttackers(g, me) {
  const pl = g.P(me);
  const opp = g.P(g.opp(me));
  const ready = pl.servants.filter((s) => g.canAttack(s));
  if (!ready.length) return [];
  const blockers = opp.servants.filter((b) => !b.exhausted && !g.stunned(b));
  const total = ready.reduce((n, s) => n + g.atk(s, { attacking: true }), 0);
  if (!blockers.length) return ready.map((s) => s.uid);
  return ready.filter((s) => {
    const a = g.atk(s, { attacking: true });
    if (a <= 0) return false;
    const hp = curHp(g, s);
    // Attack if no single blocker can kill it without dying itself
    const threats = blockers.filter((b) => g.canBlock(b, s) && g.atk(b, { blocking: true }) + g.classBonus(b, s) >= hp && curHp(g, b) > a + g.classBonus(s, b));
    return !threats.length || s.evade > 0 || s.guts > 0 || opp.hp <= total;
  }).map((s) => s.uid);
}

function chooseBlocks(g, me) {
  const pl = g.P(me);
  const atks = g.combat.attackers.map((u) => g.findServant(u)).filter(Boolean)
    .sort((a, b) => g.atk(b, { attacking: true }) - g.atk(a, { attacking: true }));
  const free = pl.servants.filter((b) => !b.exhausted && !g.stunned(b));
  const blocks = {};
  let incoming = atks.reduce((n, a) => n + g.atk(a, { attacking: true }), 0);
  const used = new Set();
  for (const a of atks) {
    const aAtk = g.atk(a, { attacking: true });
    const opts = free.filter((b) => !used.has(b.uid) && g.canBlock(b, a));
    const dmgTo = (b) => aAtk + g.classBonus(a, b);
    const dmgFrom = (b) => g.atk(b, { blocking: true }) + g.classBonus(b, a);
    // 1) a block that kills it and survives, 2) one that survives, 3) a trade, 4) a chump if the hit is lethal
    const pick =
      opts.find((b) => dmgFrom(b) >= curHp(g, a) && dmgTo(b) < curHp(g, b)) ||
      opts.find((b) => dmgTo(b) < curHp(g, b) || b.evade > 0) ||
      opts.find((b) => dmgFrom(b) >= curHp(g, a) && value(g, b) <= value(g, a)) ||
      (incoming >= pl.hp ? [...opts].sort((x, y) => value(g, x) - value(g, y))[0] : null);
    if (pick) { blocks[a.uid] = pick.uid; used.add(pick.uid); incoming -= aAtk; }
  }
  return blocks;
}

// ---------- prompts & mulligan ----------
function answerPrompt(g, me) {
  const pr = g.prompt;
  const pl = g.P(me);
  const opts = pr.options.map((o) => ({ ...o, card: g.C(o.cardId) }));
  const leylines = pl.leylines.length;
  const t = pr.title.toLowerCase();
  let ranked;
  if (t.includes('to my darling')) {
    const c = opts[0].card;
    const bottom = c.type === 'leyline' ? leylines >= 5 : leylines < 3;
    return bottom ? [opts[0].uid] : [];
  }
  if (t.includes('summoning circle') || t.includes('order change')) {
    ranked = [...opts].sort((a, b) => R.manaValue(b.card.cost) - R.manaValue(a.card.cost));
    return ranked.slice(0, pr.max).map((o) => o.uid);
  }
  // discard / put on bottom: lose the least useful card
  const worth = (o) => (o.card.type === 'leyline' ? (leylines >= 5 ? -1 : 3) : R.manaValue(R.effectiveCost(o.card)) > leylines + 2 ? 0 : 2 + R.manaValue(R.effectiveCost(o.card)) / 10);
  ranked = [...opts].sort((a, b) => worth(a) - worth(b));
  return ranked.slice(0, Math.max(pr.min, 0)).map((o) => o.uid);
}

function mulligan(g, me) {
  const pl = g.P(me);
  const lands = pl.hand.filter((c) => g.C(c.cardId).type === 'leyline').length;
  if (pl.mulligans === 0 && (lands < 2 || lands > 5)) return { type: 'mulligan' };
  // bottom the worst cards
  const worst = [...pl.hand].sort((a, b) => {
    const s = (c) => (g.C(c.cardId).type === 'leyline' ? (lands > 3 ? 0 : 5) : 5 - R.manaValue(R.effectiveCost(g.C(c.cardId))) / 2);
    return s(a) - s(b);
  });
  return { type: 'keep', bottom: worst.slice(0, pl.mulligans).map((c) => c.uid) };
}

// ---------- main entry ----------
function tryAll(g, me, list) {
  for (const a of list) {
    try { g.act(me, a); return a; } catch (e) { if (!(e instanceof GameError)) throw e; }
  }
  return null;
}

function takeAction(g, me) {
  if (!needsAction(g, me)) return null;
  if (g.phase === 'mulligan') return tryAll(g, me, [mulligan(g, me), { type: 'keep', bottom: g.P(me).hand.slice(0, g.P(me).mulligans).map((c) => c.uid) }]);
  if (g.prompt) {
    const picks = answerPrompt(g, me);
    return tryAll(g, me, [{ type: 'prompt', picks }, { type: 'prompt', picks: g.prompt.options.slice(0, g.prompt.min).map((o) => o.uid) }]);
  }
  if (g.phase === 'block') return tryAll(g, me, [{ type: 'block', blocks: chooseBlocks(g, me) }, { type: 'block', blocks: {} }]);
  if (g.phase === 'window') {
    const defending = g.active !== me;
    const list = [...npCandidates(g, me, defending)];
    if (defending) list.push(...castCandidates(g, me, true).slice(0, 1));
    list.push({ type: 'pass' });
    return tryAll(g, me, list);
  }
  // main phases
  const list = [
    ...leylineCandidates(g, me),
    ...castCandidates(g, me, false),
    ...npCandidates(g, me, false),
    ...abilityCandidates(g, me),
    ...mysticCandidates(g, me),
  ];
  if (g.phase === 'main1') list.push({ type: 'attack', uids: chooseAttackers(g, me) }, { type: 'attack', uids: [] });
  list.push({ type: 'endTurn' });
  return tryAll(g, me, list);
}

module.exports = { takeAction, needsAction };
