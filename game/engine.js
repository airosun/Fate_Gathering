// Fate/Gathering rules engine. The server owns one Game per room; clients send actions and receive views.
const R = require('../public/rules');
const EFFECTS = require('./effects');

const MAX_CHARGE = 5;
const HAND_LIMIT = 7;
const START_HP = 20;
const ADV = { Saber: 'Lancer', Lancer: 'Archer', Archer: 'Saber', Rider: 'Caster', Caster: 'Assassin', Assassin: 'Rider', Ruler: 'Moon Cancer', 'Moon Cancer': 'Avenger', Avenger: 'Ruler' };

class GameError extends Error {}
const fail = (msg) => { throw new GameError(msg); };

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

class Game {
  // cards: { id: card } snapshot from the store. seats: [{ name, deck }, { name, deck }]
  constructor(cards, seats) {
    this.cards = cards;
    this.uidN = 1;
    this.turn = 0;
    this.active = Math.random() < 0.5 ? 0 : 1;
    this.phase = 'mulligan';
    this.logs = [];
    this.winner = null;
    this.prompt = null;
    this.combat = null;
    this.survivors = [];
    this.players = seats.map((seat, i) => {
      const deck = [];
      for (const [id, n] of Object.entries(seat.deck.cards)) for (let k = 0; k < n; k++) deck.push(this.newCard(id, i));
      shuffle(deck);
      const mystic = this.cards[seat.deck.mystic];
      return {
        index: i, name: seat.name, hp: START_HP, seals: 3, deck, hand: [], throne: [],
        servants: [], leylines: [], fields: [], floating: 0, landPlayed: false,
        mystic: { id: mystic.id, cooldowns: mystic.skills.map(() => 0) },
        attackOrderTurn: -1, mulligans: 0, kept: false,
      };
    });
    for (const p of this.players) this.draw(p.index, 7, true);
    this.log(`${this.players[this.active].name} will go first.`);
    this.mulliganPrompts();
  }

  // ---------- basics ----------
  C(id) { return this.cards[id] || { id, name: id, type: 'unknown' }; }
  newCard(cardId, owner) { return { uid: 'c' + this.uidN++, cardId, owner }; }
  log(msg) { this.logs.push(msg); if (this.logs.length > 80) this.logs.shift(); }
  opp(p) { return 1 - p; }
  P(p) { return this.players[p]; }

  allServants() { return this.players.flatMap((pl) => pl.servants); }
  findServant(uid) {
    for (const pl of this.players) {
      const s = pl.servants.find((x) => x.uid === uid);
      if (s) return s;
    }
    return null;
  }
  ctrl(s) { return this.players.findIndex((pl) => pl.servants.includes(s)); }
  card(s) { return s.token ? s.token : this.C(s.cardId); }

  draw(p, n = 1, silent) {
    const pl = this.P(p);
    for (let i = 0; i < n; i++) {
      if (!pl.deck.length) {
        if (this.phase !== 'mulligan') { this.log(`${pl.name} has no cards left to draw.`); this.lose(p); }
        return;
      }
      pl.hand.push(pl.deck.shift());
    }
    if (!silent) this.log(`${pl.name} draws ${n === 1 ? 'a card' : n + ' cards'}.`);
  }

  lose(p) {
    if (this.winner !== null) return;
    this.winner = this.opp(p);
    this.phase = 'over';
    this.prompt = null;
    this.log(`${this.P(this.winner).name} wins!`);
  }

  // ---------- servant stats ----------
  hasBond(s, bondId) { return (s.ces || []).some((ce) => ce.cardId === bondId); }
  hasCE(s, ceId) { return (s.ces || []).some((ce) => ce.cardId === ceId); }
  fieldsOf(p) { return this.P(p).fields.map((f) => f.cardId); }
  colorsOfServant(s) { return R.colorsOf(this.card(s)); }
  isColor(s, c) { return this.colorsOfServant(s).includes(c); }

  keywords(s) {
    const set = new Set(String(this.card(s).keywords || '').split(',').map((k) => k.trim()).filter(Boolean));
    (s.extraKw || []).forEach((k) => set.add(k));
    if (this.hasCE(s, 'ce-aerial-drive')) set.add('Riding');
    if (this.hasCE(s, 'ce-imaginary-around')) set.add('Critical');
    if (this.hasCE(s, 'ce-the-black-grail')) set.add('Burn');
    return set;
  }
  hasKw(s, k) { return this.keywords(s).has(k); }

  modSum(s, key) { return (s.mods || []).reduce((a, m) => a + (m[key] || 0), 0); }

  maxHp(s) {
    const c = this.card(s);
    let hp = Number(c.hp) || 0;
    hp += this.modSum(s, 'hp');
    if (this.hasCE(s, 'ce-golden-sumo')) hp += 2;
    if (this.hasBond(s, 'bond-castle-of-snow') || this.hasBond(s, 'bond-encounter-at-gojou-ouhashi')) hp += 2;
    if (this.hasBond(s, 'bond-ariadne-s-thread')) hp += 1;
    const p = this.ctrl(s);
    if (c.class === 'Caster' && p >= 0 && this.fieldsOf(p).includes('bounded_field-territory-creation')) hp += 1;
    if (s.token && p >= 0 && this.P(p).servants.some((x) => x.cardId === 'servant-iskandar' && this.hasBond(x, 'bond-gordian-knot'))) hp += 1;
    return Math.max(1, hp);
  }

  atk(s, ctx = {}) {
    const c = this.card(s);
    const p = this.ctrl(s);
    let a = Number(c.atk) || 0;
    a += this.modSum(s, 'atk');
    if (this.hasCE(s, 'ce-limited-zero-over')) a += 2;
    if (this.hasCE(s, 'ce-golden-sumo')) a += 1;
    if (this.hasBond(s, 'bond-the-glory-of-the-past') || this.hasBond(s, 'bond-desecrated-mask-of-death') ||
        this.hasBond(s, 'bond-love-is-not-here') || this.hasBond(s, 'bond-ariadne-s-thread')) a += 1;
    if (ctx.attacking && this.hasBond(s, 'bond-otherworldly-phantom-horse')) a += 1;
    if (ctx.blocking && this.hasBond(s, 'bond-thermopylae')) a += 1;
    if (p >= 0) {
      const mine = this.P(p).servants;
      a += mine.filter((x) => x !== s && x.cardId === 'servant-artoria-pendragon').length;
      if (this.isColor(s, 'buster') && this.fieldsOf(p).includes('bounded_field-singularity-f-fuyuki')) a += 1;
      if (ctx.attacking && this.P(p).attackOrderTurn === this.turn) a += 1;
      if (s.token && mine.some((x) => x.cardId === 'servant-iskandar' && this.hasBond(x, 'bond-gordian-knot'))) a += 1;
    }
    if (s.cardId === 'servant-eric-bloodaxe' && s.damage > 0) a += 1;
    return Math.max(0, a);
  }

  manifesting(s) { return s.summonedTurn === this.turn && !s.haste && !EFFECTS.alwaysHaste(s.cardId); }
  stunned(s) { return s.stunUntil != null && s.stunUntil >= this.turn; }

  npCost(s, mode) {
    const c = this.card(s);
    let n = Number(c.npCharges) || 3;
    if (this.hasBond(s, 'bond-my-life-is-abominable') || this.hasBond(s, 'bond-profoundly-conducive')) n = 2;
    if (this.hasCE(s, 'ce-aerial-drive') && this.isColor(s, 'quick')) n = Math.max(1, n - 1);
    if (mode && s.cardId === 'servant-emiya' && this.hasBond(s, 'bond-hunter-of-the-red-plains') && s.lastMode && s.lastMode !== mode) n = Math.max(1, n - 1);
    return n;
  }

  npBonus(s) {
    let b = 0;
    if (this.hasCE(s, 'ce-heaven-s-feel')) b += 2;
    if (this.hasCE(s, 'ce-the-black-grail')) b += 3;
    if (this.hasCE(s, 'ce-limited-zero-over')) b += 1;
    if (this.hasCE(s, 'ce-formal-craft') && this.isColor(s, 'arts')) b += 1;
    return b;
  }

  // ---------- state changes ----------
  gainCharge(s, n) {
    if (!s || n <= 0) return;
    let add = n;
    if (this.isColor(s, 'arts')) add += 1;
    const p = this.ctrl(s);
    if (this.card(s).class === 'Caster' && p >= 0 && this.fieldsOf(p).includes('bounded_field-territory-creation')) add += 1;
    s.charges = Math.min(MAX_CHARGE, (s.charges || 0) + add);
  }

  addMod(s, mod) { (s.mods = s.mods || []).push(mod); }
  // expires: 'eot' (end of this turn), { until: p } (start of player p's next turn), or null (permanent)
  buff(s, atk, hp, expires, debuff = false) { this.addMod(s, { atk, hp, expires, debuff }); }

  stun(s) {
    const c = this.ctrl(s);
    s.stunUntil = this.turn + (this.active === c ? 2 : 1);
    this.log(`${this.card(s).name} is Stunned.`);
  }

  healMaster(p, n) { this.P(p).hp += n; }

  damageMaster(p, n, sourceName) {
    if (n <= 0) return;
    this.P(p).hp -= n;
    this.log(`${this.P(p).name} takes ${n} damage${sourceName ? ' from ' + sourceName : ''}.`);
    if (this.P(p).hp <= 0) this.lose(p);
  }

  // Deals damage to a Servant. Returns damage actually dealt.
  damage(t, amount, opts = {}) {
    if (!t || !this.findServant(t.uid)) return 0;
    const src = opts.source;
    if (src && t.damage > 0) {
      if (src.cardId === 'servant-charles-henri-sanson') amount += 1;
      if (src.cardId === 'servant-jack-the-ripper') amount += 2;
    }
    if (opts.combat && t.cardId === 'servant-mash-kyrielight' && !opts.ignoreDefense) amount -= 1;
    if (amount <= 0) return 0;
    if (!opts.pierce) {
      if (t.invincible > 0) { t.invincible--; this.log(`${this.card(t).name}'s Invincible blocks the damage.`); return 0; }
      if (opts.combat && t.evade > 0) { t.evade--; this.log(`${this.card(t).name} Evades.`); return 0; }
    }
    t.damage = (t.damage || 0) + amount;
    if (src) t.lastHitBy = src.uid;
    if (opts.noGuts) t.noGuts = true;
    this.survivors.push(t);
    if (src && src.cardId === 'servant-eric-bloodaxe' && this.hasBond(src, 'bond-blood-sucking-axe')) {
      const p = this.ctrl(src);
      if (p >= 0) this.healMaster(p, 1);
    }
    return amount;
  }

  destroy(t, opts = {}) {
    if (!t) return;
    t.damage = Math.max(t.damage || 0, this.maxHp(t));
    if (opts.noGuts) t.noGuts = true;
    if (opts.source) t.lastHitBy = opts.source.uid;
  }

  // State-based checks: Guts, Preserve, deaths and their triggers. Loops until stable.
  settle() {
    let changed = true;
    let guard = 0;
    while (changed && guard++ < 50) {
      changed = false;
      for (const pl of this.players) {
        for (const s of [...pl.servants]) {
          if ((s.damage || 0) < this.maxHp(s)) continue;
          const name = this.card(s).name;
          if (!s.noGuts && s.preserve) {
            s.preserve = false; s.damage = this.maxHp(s) - 1; this.log(`${name} is Preserved by a Command Seal.`); continue;
          }
          if (!s.noGuts && (s.tempGuts > 0 || s.guts > 0)) {
            if (s.tempGuts > 0) s.tempGuts--; else s.guts--;
            s.damage = this.maxHp(s) - 1;
            this.log(`${name} activates Guts and stays at 1 HP.`);
            continue;
          }
          this.kill(s);
          changed = true;
        }
      }
    }
    // "Each time he survives damage" triggers
    const surv = this.survivors;
    this.survivors = [];
    for (const s of new Set(surv)) {
      if (!this.findServant(s.uid)) continue;
      if (s.cardId === 'servant-spartacus') {
        this.buff(s, 1, 0, 'eot');
        if (this.hasBond(s, 'bond-insurrection')) this.buff(s, 0, 1, null);
      }
    }
    for (const pl of this.players) if (pl.hp <= 0) this.lose(pl.index);
  }

  kill(s) {
    const p = this.ctrl(s);
    const pl = this.P(p);
    const name = this.card(s).name;
    pl.servants.splice(pl.servants.indexOf(s), 1);
    this.log(`${name} is defeated.`);
    // CEs go to their owners' Thrones; the Servant to its owner's (tokens vanish)
    for (const ce of s.ces || []) this.P(ce.owner).throne.push({ uid: ce.uid, cardId: ce.cardId, owner: ce.owner });
    if (!s.token) this.P(s.owner).throne.push({ uid: s.uid, cardId: s.cardId, owner: s.owner });
    const killer = s.lastHitBy && this.findServant(s.lastHitBy);
    if (killer && killer.cardId === 'servant-mordred' && this.hasBond(killer, 'bond-who-am-i') && this.ctrl(killer) !== p) this.gainCharge(killer, 1);
    if (s.cardId === 'servant-arash') {
      for (const e of [...this.P(this.opp(p)).servants]) this.damage(e, 1, { source: s });
    }
    if (s.cardId === 'servant-georgios' && this.hasBond(s, 'bond-what-can-be-left-behind')) {
      const heir = [...pl.servants].sort((a, b) => this.maxHp(b) - this.maxHp(a))[0];
      if (heir) {
        (heir.extraKw = heir.extraKw || []).push('Taunt');
        this.buff(heir, 0, 2, null);
        this.log(`${this.card(heir).name} inherits Taunt and +0/+2.`);
      }
    }
  }

  // ---------- Prana ----------
  // Pays a cost by exhausting Leylines (and using floating Prana). Returns false if it can't be paid.
  pay(p, costStr, dry = false) {
    const pl = this.P(p);
    const cost = R.parseCost(costStr);
    const avail = pl.leylines.filter((l) => !l.exhausted).map((l) => ({ l, col: { 'leyline-buster-leyline': 'B', 'leyline-arts-leyline': 'A', 'leyline-quick-leyline': 'Q' }[l.cardId] || '*' }));
    let floating = pl.floating;
    const used = [];
    const take = (pred) => {
      const i = avail.findIndex(pred);
      if (i < 0) return false;
      used.push(avail[i].l);
      avail.splice(i, 1);
      return true;
    };
    const count = (c) => avail.filter((x) => x.col === c).length;
    // fixed colors first, hybrids after
    const syms = [...cost.symbols].sort((a, b) => a.includes('/') - b.includes('/'));
    for (const sym of syms) {
      const opts = sym.split('/');
      opts.sort((a, b) => count(b) - count(a));
      let ok = false;
      for (const o of opts) if (take((x) => x.col === o)) { ok = true; break; }
      if (!ok && floating > 0) { floating--; ok = true; }
      if (!ok) ok = take((x) => x.col === '*');
      if (!ok) return false;
    }
    for (let i = 0; i < cost.generic; i++) {
      if (floating > 0) { floating--; continue; }
      // use the color we have most of, keep any-color Leylines for last
      const cols = ['B', 'A', 'Q'].sort((a, b) => count(b) - count(a));
      if (!(take((x) => x.col === cols[0]) || take((x) => x.col !== '*') || take(() => true))) return false;
    }
    if (!dry) {
      used.forEach((l) => (l.exhausted = true));
      pl.floating = floating;
    }
    return true;
  }

  availablePrana(p) {
    const pl = this.P(p);
    return pl.leylines.filter((l) => !l.exhausted).length + pl.floating;
  }

  // ---------- targeting ----------
  targetable(p, t, sourceType) {
    if (sourceType === 'spell' && this.ctrl(t) !== p) {
      const side = this.P(this.ctrl(t)).servants;
      if (side.some((x) => x !== t && x.cardId === "servant-jeanne-d-arc")) return false;
    }
    return true;
  }

  tauntCheck(p, chosen, sourceType) {
    const enemy = this.P(this.opp(p)).servants.filter((x) => this.targetable(p, x, sourceType));
    const taunts = enemy.filter((x) => this.hasKw(x, 'Taunt'));
    if (!taunts.length) return;
    for (const c of chosen) if (c && this.ctrl(c) === this.opp(p) && !this.hasKw(c, 'Taunt')) fail(`You must target a Taunt Servant (${taunts.map((x) => this.card(x).name).join(', ')}).`);
  }

  sideOk(p, s, side) {
    const c = this.ctrl(s);
    return side === 'any' || (side === 'own' && c === p) || (side === 'enemy' && c !== p);
  }

  // Validates a target answer against a spec and returns resolved objects.
  resolveTarget(p, spec, t, sourceType, self) {
    if (!spec) return null;
    if (spec.optional && (t === null || t === undefined || (Array.isArray(t) && !t.length))) return null;
    const asServant = (uid) => {
      const s = this.findServant(uid);
      if (!s) fail('Pick a Servant on the field.');
      if (!this.sideOk(p, s, spec.side || 'any')) fail(spec.side === 'own' ? 'Pick one of your Servants.' : 'Pick an enemy Servant.');
      if (!this.targetable(p, s, sourceType)) fail(`${this.card(s).name} can't be targeted by enemy Spells while Jeanne d'Arc protects it.`);
      if (spec.filter && !EFFECTS.filters[spec.filter](this, s, self)) fail(spec.filterText || 'That Servant is not a legal target.');
      if (spec.notSelf && self && s === self) fail('Pick a different Servant.');
      return s;
    };
    switch (spec.type) {
      case 'servant': {
        const s = asServant(t);
        if (spec.side !== 'own') this.tauntCheck(p, [s], sourceType);
        return s;
      }
      case 'servantOrMaster': {
        if (t === 'master') return 'master';
        const s = asServant(t);
        this.tauntCheck(p, [s], sourceType);
        return s;
      }
      case 'upTo': {
        const list = [...new Set(Array.isArray(t) ? t : [])].map(asServant);
        if (!list.length) fail('Pick at least one Servant.');
        if (list.length > spec.count) fail(`Pick up to ${spec.count}.`);
        this.tauntCheck(p, list, sourceType);
        return list;
      }
      case 'split': {
        const list = Array.isArray(t) ? t : [];
        if (!list.length) fail('Assign the damage.');
        if (list.length > spec.amount) fail(`Assign at most ${spec.amount} damage.`);
        return list.map((x) => (x === 'master' ? 'master' : asServant(x)));
      }
      case 'ce': case 'ceOrField': {
        for (const s of this.allServants()) {
          const ce = (s.ces || []).find((c) => c.uid === t);
          if (ce) return { kind: 'ce', ce, host: s };
        }
        if (spec.type === 'ceOrField') {
          for (const pl of this.players) {
            const f = pl.fields.find((x) => x.uid === t);
            if (f) return { kind: 'field', field: f, owner: pl.index };
          }
        }
        fail(spec.type === 'ce' ? 'Pick a Craft Essence.' : 'Pick a Craft Essence or Bounded Field.');
      }
      // falls through never
      case 'mode': {
        if (!t || !spec.modes[t.mode]) fail('Pick a mode.');
        return { mode: t.mode, target: this.resolveTarget(p, spec.modes[t.mode], t.target, sourceType, self) };
      }
      default: return null;
    }
  }

  // ---------- turn flow ----------
  mulliganPrompts() {
    for (const pl of this.players) pl.kept = false;
  }

  startTurn(p) {
    this.turn++;
    this.active = p;
    this.phase = 'main1';
    const pl = this.P(p);
    pl.landPlayed = false;
    pl.floating = 0;
    pl.npUsed = {};
    this.log(`— Turn ${this.turn}: ${pl.name} —`);
    // "until your next turn" effects end
    for (const s of this.allServants()) s.mods = (s.mods || []).filter((m) => !(m.expires && m.expires.until === p));
    pl.servants.forEach((s) => (s.exhausted = false));
    pl.leylines.forEach((l) => (l.exhausted = false));
    pl.mystic.cooldowns = pl.mystic.cooldowns.map((c) => Math.max(0, c - 1));
    for (const s of pl.servants) {
      if (s.cardId === 'servant-heracles' && s.guts === 0 && (s.gutsRegains || 0) > 0) { s.guts = 1; s.gutsRegains--; this.log('Heracles regains Guts.'); }
      if (this.hasBond(s, 'bond-revelation-from-heaven')) this.healMaster(p, 1);
      if (this.hasBond(s, 'bond-the-misty-night-of-london') || this.hasBond(s, 'bond-heaven-among-the-mountains')) s.evade = Math.max(s.evade || 0, 1);
      if (this.hasCE(s, 'ce-prisma-cosmos')) this.gainCharge(s, 1);
      if (this.hasKw(s, 'Burn')) { this.log(`${this.card(s).name} takes 1 Burn damage.`); this.damage(s, 1, { pierce: true }); }
    }
    const fuyuki = this.players.reduce((n, x) => n + x.fields.filter((f) => f.cardId === 'bounded_field-singularity-f-fuyuki').length, 0);
    if (fuyuki) {
      this.log('Singularity F: Fuyuki burns every Servant.');
      for (let i = 0; i < fuyuki; i++) for (const s of this.allServants()) this.damage(s, 1, { pierce: true });
    }
    this.settle();
    if (this.winner !== null) return;
    if (this.turn > 1) this.draw(p, 1);
    if (this.winner !== null) return;
    const scry = pl.servants.find((s) => this.hasBond(s, 'bond-to-my-darling'));
    if (scry && pl.deck.length) {
      this.setPrompt(p, 'To My Darling: put your top card on the bottom?', [pl.deck[0]], 0, 1, (g, picked) => {
        if (picked.length) { pl.deck.push(pl.deck.shift()); g.log(`${pl.name} puts their top card on the bottom.`); }
      }, { confirmText: 'Done', pickText: 'Select to bottom it' });
    }
  }

  endTurn(p) {
    const pl = this.P(p);
    if (pl.hand.length > HAND_LIMIT) {
      const n = pl.hand.length - HAND_LIMIT;
      this.setPrompt(p, `Discard ${n} card${n > 1 ? 's' : ''} (hand limit 7).`, pl.hand, n, n, (g, picked) => {
        for (const c of picked) { pl.hand.splice(pl.hand.indexOf(c), 1); pl.throne.push(c); }
        g.log(`${pl.name} discards ${n}.`);
        g.cleanupAndPass(p);
      });
      return;
    }
    this.cleanupAndPass(p);
  }

  cleanupAndPass(p) {
    // Charmed Servants go home
    for (const pl of this.players) {
      for (const s of [...pl.servants]) {
        if (s.charmedFrom != null) {
          pl.servants.splice(pl.servants.indexOf(s), 1);
          this.P(s.charmedFrom).servants.push(s);
          s.charmedFrom = null;
          s.exhausted = true;
        }
      }
    }
    for (const s of this.allServants()) {
      s.damage = 0;
      s.noGuts = false;
      s.tempGuts = 0;
      s.preserve = false;
      s.haste = false;
      s.mods = (s.mods || []).filter((m) => m.expires !== 'eot');
      if (s.stunUntil != null && s.stunUntil <= this.turn) s.stunUntil = null;
    }
    this.combat = null;
    this.startTurn(this.opp(p));
  }

  setPrompt(player, title, cards, min, max, resolve, extra = {}) {
    this.prompt = { player, title, options: cards.map((c) => ({ uid: c.uid, cardId: c.cardId })), min, max, resolve, ...extra };
  }

  // ---------- actions ----------
  act(p, a) {
    if (this.winner !== null) fail('The game is over.');
    if (!a || typeof a.type !== 'string') fail('Bad action.');
    this.survivors = [];

    if (a.type === 'mulligan' || a.type === 'keep') return this.doMulligan(p, a);
    if (this.prompt) {
      if (a.type !== 'prompt') fail(this.prompt.player === p ? 'Answer the prompt first.' : 'Waiting for your opponent.');
      if (this.prompt.player !== p) fail('Waiting for your opponent.');
      return this.answerPrompt(p, a.picks || []);
    }
    if (this.phase === 'mulligan') fail('Finish mulligans first.');

    const inWindow = this.phase === 'window' && this.combat && this.combat.priority === p;
    const myMain = this.active === p && (this.phase === 'main1' || this.phase === 'main2');
    const fast = myMain || inWindow; // when instants, NPs and Seals can be used

    switch (a.type) {
      case 'leyline': return this.playLeyline(p, a, myMain);
      case 'cast': return this.cast(p, a, myMain, fast);
      case 'np': if (!fast) fail('You can fire NPs in your main phase or during battle.'); return this.fireNP(p, a);
      case 'ability': if (!fast) fail('Not now.'); return this.useAbility(p, a);
      case 'seal': if (!fast) fail('Command Seals can be used in your main phase or during battle.'); return this.useSeal(p, a);
      case 'mystic': if (!myMain) fail('Mystic Code skills are used in your main phase.'); return this.useMystic(p, a);
      case 'attack': return this.declareAttack(p, a);
      case 'block': return this.declareBlocks(p, a);
      case 'pass': return this.passPriority(p);
      case 'endTurn':
        if (!myMain) fail('It is not your main phase.');
        return this.endTurn(p);
      default: fail('Unknown action.');
    }
  }

  after(p) {
    this.settle();
    if (this.combat && this.phase === 'window') {
      this.combat.passed = [false, false];
      this.combat.priority = p;
    }
  }

  doMulligan(p, a) {
    if (this.phase !== 'mulligan') fail('Mulligans are over.');
    const pl = this.P(p);
    if (pl.kept) fail('You already kept.');
    if (a.type === 'mulligan') {
      if (pl.mulligans >= 6) fail('No more mulligans.');
      pl.deck.push(...pl.hand);
      pl.hand = [];
      shuffle(pl.deck);
      this.draw(p, 7, true);
      pl.mulligans++;
      this.log(`${pl.name} takes a mulligan.`);
      return;
    }
    if (pl.mulligans > 0) {
      const picks = (a.bottom || []).map((uid) => pl.hand.find((c) => c.uid === uid));
      if (picks.length !== pl.mulligans || picks.some((x) => !x) || new Set(picks).size !== picks.length) fail(`Put exactly ${pl.mulligans} card(s) on the bottom.`);
      for (const c of picks) { pl.hand.splice(pl.hand.indexOf(c), 1); pl.deck.push(c); }
    }
    pl.kept = true;
    this.log(`${pl.name} keeps ${pl.hand.length}.`);
    if (this.players.every((x) => x.kept)) this.startTurn(this.active);
  }

  answerPrompt(p, picks) {
    const pr = this.prompt;
    const chosen = [...new Set(picks)].map((uid) => pr.options.find((o) => o.uid === uid)).filter(Boolean);
    if (chosen.length < pr.min || chosen.length > pr.max) fail(pr.min === pr.max ? `Pick ${pr.min}.` : `Pick ${pr.min}–${pr.max}.`);
    // map back to real objects where possible
    const pl = this.P(p);
    const real = chosen.map((o) => pl.hand.find((c) => c.uid === o.uid) || pl.deck.find((c) => c.uid === o.uid) || o);
    this.prompt = null;
    pr.resolve(this, real);
    this.settle();
  }

  playLeyline(p, a, myMain) {
    if (!myMain) fail('Leylines are played in your main phase.');
    const pl = this.P(p);
    if (pl.landPlayed) fail('You already played a Leyline this turn.');
    const c = pl.hand.find((x) => x.uid === a.uid);
    if (!c || this.C(c.cardId).type !== 'leyline') fail('That is not a Leyline in your hand.');
    pl.hand.splice(pl.hand.indexOf(c), 1);
    pl.leylines.push({ uid: c.uid, cardId: c.cardId, owner: p, exhausted: c.cardId === 'leyline-chaldea-leyline' });
    pl.landPlayed = true;
    this.log(`${pl.name} plays ${this.C(c.cardId).name}.`);
  }

  cast(p, a, myMain, fast) {
    const pl = this.P(p);
    const c = pl.hand.find((x) => x.uid === a.uid);
    if (!c) fail('That card is not in your hand.');
    const card = this.C(c.cardId);
    const fx = EFFECTS.cards[c.cardId] || {};
    if (card.type === 'command_code') { if (!fast) fail('Command Codes are played in your main phase or during battle.'); }
    else if (!myMain) fail(`${card.name} can only be played in your main phase.`);
    if (card.type === 'leyline') fail('Play Leylines with the Leyline action.');

    let target = null;
    if (card.type === 'ce' || card.type === 'bond_ce') {
      const host = this.findServant(a.target);
      if (!host || this.ctrl(host) !== p) fail('Equip a Craft Essence to one of your Servants.');
      if (card.type === 'bond_ce' && host.cardId !== card.servant) fail(`${card.name} can only be equipped to ${this.C(card.servant).name}.`);
      if (host.token) fail('Tokens cannot hold Craft Essences.');
      target = host;
    } else {
      const spec = EFFECTS.spec(card.type === 'servant' ? fx.onSummonTarget : fx.target, this, null, p);
      target = this.resolveTarget(p, spec, a.target, card.type, null);
      if (spec && !spec.optional && target === null) fail('Pick a target.');
    }
    if (!this.pay(p, R.effectiveCost(card))) fail(`Not enough Prana for ${card.name} (${R.effectiveCost(card) || '0'}).`);
    pl.hand.splice(pl.hand.indexOf(c), 1);

    if (card.type === 'servant') {
      const s = this.summon(p, c);
      this.log(`${pl.name} summons ${card.name}.`);
      if (fx.onSummon) fx.onSummon(this, s, target, p);
    } else if (card.type === 'ce' || card.type === 'bond_ce') {
      (target.ces = target.ces || []).push({ uid: c.uid, cardId: c.cardId, owner: p });
      this.log(`${pl.name} equips ${card.name} to ${this.card(target).name}.`);
      if (c.cardId === 'ce-kaleidoscope') target.charges = Math.min(MAX_CHARGE, (target.charges || 0) + 3);
      if (c.cardId === 'ce-iron-willed-training') target.evade = (target.evade || 0) + 1;
      if (c.cardId === 'bond-key-of-the-king-s-law') this.gainCharge(target, 2);
    } else if (card.type === 'bounded_field') {
      pl.fields.push({ uid: c.uid, cardId: c.cardId, owner: p });
      this.log(`${pl.name} raises ${card.name}.`);
    } else {
      this.log(`${pl.name} casts ${card.name}.`);
      if (fx.run) fx.run(this, p, target);
      pl.throne.push(c);
    }
    this.after(p);
  }

  summon(p, c, opts = {}) {
    const card = this.C(c.cardId);
    const kw = new Set(String(card.keywords || '').split(',').map((k) => k.trim()));
    const s = {
      uid: c.uid, cardId: c.cardId, owner: c.owner, damage: 0, mods: [], charges: 0, ces: [],
      guts: kw.has('Guts') ? 1 : 0, evade: kw.has('Evade') ? 1 : 0, invincible: 0, tempGuts: 0,
      exhausted: false, summonedTurn: this.turn, haste: !!opts.haste, stunUntil: null, extraKw: [],
      gutsRegains: c.cardId === 'servant-heracles' ? 2 : 0,
    };
    this.P(p).servants.push(s);
    return s;
  }

  makeToken(p, atk, hp, opts = {}) {
    const s = this.summon(p, { uid: 't' + this.uidN++, cardId: 'token-soldier', owner: p }, opts);
    s.token = { id: 'token-soldier', name: 'Soldier', type: 'servant', class: 'Soldier', color: 'buster', atk, hp, keywords: '', rarity: 0 };
    return s;
  }

  fireNP(p, a) {
    const s = this.findServant(a.uid);
    if (!s || this.ctrl(s) !== p) fail('Pick one of your Servants.');
    if (s.token) fail('Tokens have no Noble Phantasm.');
    const fx = EFFECTS.cards[s.cardId] || {};
    if (!fx.np) fail('This Servant has no NP effect.');
    if (s.npTurn === this.turn) fail('Each Servant can fire its NP once per turn.');
    const spec = EFFECTS.spec(fx.np.target, this, s, p);
    const t = this.resolveTarget(p, spec, a.target, 'np', s);
    if (spec && !spec.optional && t === null) fail('Pick a target.');
    const mode = t && t.mode;
    const cost = this.npCost(s, mode);
    if ((s.charges || 0) < cost) fail(`${this.card(s).name} needs ${cost} NP charges.`);
    s.charges -= cost;
    s.npTurn = this.turn;
    this.log(`${this.card(s).name} fires ${this.card(s).npName}!`);
    fx.np.run(this, s, t, p);
    if (mode) s.lastMode = mode;
    if (s.cardId === 'servant-medusa' && this.hasBond(s, 'bond-shapeless-island')) s.evade = (s.evade || 0) + 1;
    this.after(p);
  }

  useAbility(p, a) {
    const s = this.findServant(a.uid);
    if (!s || this.ctrl(s) !== p) fail('Pick one of your Servants.');
    const ab = (EFFECTS.cards[s.cardId] || {}).ability;
    if (!ab) fail('This Servant has no activated ability.');
    if (ab.exhaust && (s.exhausted || this.stunned(s))) fail(`${this.card(s).name} is exhausted.`);
    if (ab.oncePerTurn && s.abilityTurn === this.turn) fail('Already used this turn.');
    const spec = EFFECTS.spec(ab.target, this, s, p);
    const t = this.resolveTarget(p, spec, a.target, 'ability', s);
    if (spec && !spec.optional && t === null) fail('Pick a target.');
    if (ab.cost && !this.pay(p, ab.cost)) fail('Not enough Prana.');
    if (ab.exhaust) s.exhausted = true;
    s.abilityTurn = this.turn;
    ab.run(this, s, t, p);
    this.after(p);
  }

  useSeal(p, a) {
    const pl = this.P(p);
    if (pl.seals <= 0) fail('No Command Seals left.');
    const s = this.findServant(a.uid);
    if (!s || this.ctrl(s) !== p) fail('Pick one of your Servants.');
    const name = this.card(s).name;
    if (a.seal === 'restore') { s.exhausted = false; s.haste = true; s.stunUntil = null; this.log(`${pl.name} uses a Command Seal: Restore ${name}.`); }
    else if (a.seal === 'empower') { s.charges = Math.min(MAX_CHARGE, (s.charges || 0) + 3); this.log(`${pl.name} uses a Command Seal: Empower ${name} (+3 NP charges).`); }
    else if (a.seal === 'preserve') { s.preserve = true; this.log(`${pl.name} uses a Command Seal: Preserve ${name} this turn.`); }
    else fail('Pick Restore, Empower or Preserve.');
    pl.seals--;
    this.after(p);
  }

  useMystic(p, a) {
    const pl = this.P(p);
    const i = Number(a.skill);
    const mc = this.C(pl.mystic.id);
    const sk = mc.skills && mc.skills[i];
    if (!sk) fail('No such skill.');
    if (pl.mystic.cooldowns[i] > 0) fail(`${sk.name} is on cooldown (${pl.mystic.cooldowns[i]}).`);
    const fx = EFFECTS.mystic[pl.mystic.id + ':' + i];
    if (!fx) fail('This skill has no effect yet.');
    const spec = EFFECTS.spec(fx.target, this, null, p);
    const t = this.resolveTarget(p, spec, a.target, 'skill', null);
    if (spec && !spec.optional && t === null) fail('Pick a target.');
    pl.mystic.cooldowns[i] = Number(sk.cooldown) || 3;
    this.log(`${pl.name} uses ${sk.name}.`);
    fx.run(this, p, t);
    this.after(p);
  }

  // ---------- combat ----------
  canAttack(s) { return !s.exhausted && !this.stunned(s) && !this.manifesting(s); }

  declareAttack(p, a) {
    if (this.active !== p || this.phase !== 'main1') fail('You can attack once, from your first main phase.');
    const pl = this.P(p);
    const list = [...new Set(a.uids || [])].map((uid) => pl.servants.find((s) => s.uid === uid));
    if (list.some((x) => !x)) fail('Attack with your own Servants.');
    for (const s of list) if (!this.canAttack(s)) fail(`${this.card(s).name} can't attack (exhausted, Stunned or Manifesting).`);
    const cal = pl.servants.find((s) => s.cardId === 'servant-caligula' && this.canAttack(s));
    if (cal && !list.includes(cal) && list.length) fail('Caligula must attack if able.');
    if (cal && !list.length) list.push(cal);
    if (!list.length) { this.phase = 'main2'; this.log(`${pl.name} skips battle.`); return; }
    list.forEach((s) => (s.exhausted = true));
    this.combat = { attackers: list.map((s) => s.uid), blocks: {}, priority: p, passed: [false, false], alone: list.length === 1 };
    this.log(`${pl.name} attacks with ${list.map((s) => this.card(s).name).join(', ')}.`);
    for (const s of list) {
      if (s.cardId === 'servant-iskandar') {
        const tok = this.makeToken(p, 1, 1);
        tok.exhausted = true;
        this.combat.attackers.push(tok.uid);
        this.log('A Soldier joins the charge.');
      }
    }
    // Chaldea Security
    const dp = this.opp(p);
    const sec = this.P(dp).fields.find((f) => f.cardId === 'bounded_field-chaldea-security');
    if (sec) {
      const att = this.combat.attackers.map((u) => this.findServant(u)).filter(Boolean).sort((x, y) => this.atk(y) - this.atk(x))[0];
      if (att) {
        this.stun(att);
        this.combat.attackers = this.combat.attackers.filter((u) => u !== att.uid);
        this.P(dp).fields.splice(this.P(dp).fields.indexOf(sec), 1);
        this.P(dp).throne.push(sec);
        this.log(`Chaldea Security stops ${this.card(att).name}.`);
      }
    }
    if (!this.combat.attackers.length) { this.combat = null; this.phase = 'main2'; return; }
    this.phase = 'block';
  }

  canBlock(b, att) {
    if (b.exhausted || this.stunned(b)) return false;
    if (this.hasKw(att, 'Riding') && !(this.hasKw(b, 'Riding') || this.card(b).class === 'Archer')) return false;
    if (att.cardId === 'servant-hassan-of-the-cursed-arm' && this.atk(b, { blocking: true }) >= 4) return false;
    return true;
  }

  declareBlocks(p, a) {
    if (this.phase !== 'block' || p === this.active) fail('Not time to block.');
    const blocks = a.blocks || {};
    const used = new Set();
    const pl = this.P(p);
    for (const [attUid, blkUid] of Object.entries(blocks)) {
      if (!blkUid) continue;
      if (!this.combat.attackers.includes(attUid)) fail('That Servant is not attacking.');
      const att = this.findServant(attUid);
      const b = pl.servants.find((s) => s.uid === blkUid);
      if (!att || !b) fail('Block with your own Servants.');
      if (used.has(blkUid)) fail(`${this.card(b).name} can only block one attacker.`);
      if (!this.canBlock(b, att)) fail(`${this.card(b).name} can't block ${this.card(att).name}.`);
      used.add(blkUid);
    }
    this.combat.blocks = Object.fromEntries(Object.entries(blocks).filter(([, v]) => v));
    const desc = Object.entries(this.combat.blocks).map(([at, bl]) => `${this.card(this.findServant(bl)).name} blocks ${this.card(this.findServant(at)).name}`);
    this.log(desc.length ? desc.join('; ') + '.' : `${pl.name} doesn't block.`);
    for (const [at, bl] of Object.entries(this.combat.blocks)) {
      const b = this.findServant(bl);
      if (b.cardId === 'servant-astolfo') this.stun(this.findServant(at));
    }
    this.phase = 'window';
    this.combat.priority = this.active;
    this.combat.passed = [false, false];
  }

  passPriority(p) {
    if (this.phase !== 'window' || this.combat.priority !== p) fail('You do not have priority.');
    this.combat.passed[p] = true;
    if (this.combat.passed[0] && this.combat.passed[1]) return this.resolveCombat();
    this.combat.priority = this.opp(p);
  }

  classBonus(a, d) {
    const ca = this.card(a).class, cd = this.card(d).class;
    let n = 0;
    if (ADV[ca] === cd) n++;
    if (ca === 'Berserker' && !a.token) n++;
    if (cd === 'Berserker' && !d.token) n++;
    return n;
  }

  hit(src, tgt, ctx) {
    let n = this.atk(src, ctx);
    if (n <= 0) return 0;
    n += this.classBonus(src, tgt);
    return n;
  }

  crit(s, n) {
    const isCrit = this.hasKw(s, 'Critical') || (s.cardId === 'servant-mordred' && this.combat.alone);
    if (isCrit && s.critTurn !== this.turn && n > 0) { s.critTurn = this.turn; this.log(`${this.card(s).name} lands a Critical hit!`); return n * 2; }
    return n;
  }

  resolveCombat() {
    const ap = this.active, dp = this.opp(ap);
    const dealt = new Map(), took = new Map();
    const pairs = [];
    for (const uid of this.combat.attackers) {
      const a = this.findServant(uid);
      if (!a || this.ctrl(a) !== ap) continue;
      const b = this.combat.blocks[uid] && this.findServant(this.combat.blocks[uid]);
      if (b && this.ctrl(b) === dp) pairs.push([a, b]);
      else {
        const n = this.crit(a, this.atk(a, { attacking: true }));
        if (n > 0) {
          this.damageMaster(dp, n, this.card(a).name);
          dealt.set(a, true);
          if (a.cardId === 'servant-edward-teach') this.draw(ap, 1);
          if (a.cardId === 'servant-eric-bloodaxe' && this.hasBond(a, 'bond-blood-sucking-axe')) this.healMaster(ap, 1);
        }
      }
    }
    // simultaneous damage
    const plan = pairs.map(([a, b]) => [a, b, this.crit(a, this.hit(a, b, { attacking: true })), this.crit(b, this.hit(b, a, { blocking: true }))]);
    for (const [a, b, na, nb] of plan) {
      const x = this.damage(b, na, { source: a, combat: true });
      const y = this.damage(a, nb, { source: b, combat: true });
      if (na > 0) dealt.set(a, true);
      if (nb > 0) dealt.set(b, true);
      if (x > 0) took.set(b, true);
      if (y > 0) took.set(a, true);
    }
    this.settle();
    for (const s of dealt.keys()) if (this.findServant(s.uid)) this.gainCharge(s, 1);
    for (const s of took.keys()) if (this.findServant(s.uid)) this.gainCharge(s, 1);
    this.combat = null;
    if (this.winner === null) this.phase = 'main2';
  }

  // ---------- views ----------
  servantView(s, viewer) {
    const c = this.card(s);
    const p = this.ctrl(s);
    const fx = EFFECTS.cards[s.cardId] || {};
    const statuses = [];
    if (this.stunned(s)) statuses.push('Stunned');
    if (this.manifesting(s)) statuses.push('Manifesting');
    if (s.evade > 0) statuses.push(`Evade${s.evade > 1 ? '×' + s.evade : ''}`);
    if (s.invincible > 0) statuses.push('Invincible');
    if (s.guts + (s.tempGuts || 0) > 0) statuses.push('Guts');
    if (s.preserve) statuses.push('Preserved');
    for (const k of this.keywords(s)) if (!['Evade', 'Guts'].includes(k)) statuses.push(k);
    if (s.charmedFrom != null) statuses.push('Charmed');
    const v = {
      uid: s.uid, cardId: s.cardId, token: s.token || null, name: c.name, cls: c.class,
      atk: this.atk(s), hp: this.maxHp(s) - (s.damage || 0), maxHp: this.maxHp(s), baseAtk: Number(c.atk) || 0, baseHp: Number(c.hp) || 0,
      charges: s.charges || 0, exhausted: !!s.exhausted, statuses, owner: s.owner,
      ces: (s.ces || []).map((ce) => ({ uid: ce.uid, cardId: ce.cardId, name: this.C(ce.cardId).name })),
      npUsed: s.npTurn === this.turn, canAttack: this.canAttack(s),
    };
    if (p === viewer && !s.token) {
      v.npCost = this.npCost(s);
      v.npTarget = fx.np ? EFFECTS.spec(fx.np.target, this, s, p) : null;
      if (fx.np) v.hasNP = true;
      if (fx.ability) {
        v.ability = { label: fx.ability.label, target: EFFECTS.spec(fx.ability.target, this, s, p), cost: fx.ability.cost || '', exhaust: !!fx.ability.exhaust };
      }
    }
    return v;
  }

  view(viewer) {
    const me = viewer === 0 || viewer === 1 ? viewer : null;
    const players = this.players.map((pl, i) => {
      const mc = this.C(pl.mystic.id);
      const out = {
        index: i, name: pl.name, hp: pl.hp, seals: pl.seals, deckCount: pl.deck.length, handCount: pl.hand.length,
        throne: pl.throne.map((c) => ({ uid: c.uid, cardId: c.cardId })), floating: pl.floating, landPlayed: pl.landPlayed,
        leylines: pl.leylines.map((l) => ({ uid: l.uid, cardId: l.cardId, exhausted: l.exhausted })),
        fields: pl.fields.map((f) => ({ uid: f.uid, cardId: f.cardId })),
        servants: pl.servants.map((s) => this.servantView(s, me)),
        mystic: { id: mc.id, name: mc.name, skills: (mc.skills || []).map((sk, k) => ({ name: sk.name, effect: sk.effect, cooldown: sk.cooldown, left: pl.mystic.cooldowns[k], target: EFFECTS.spec((EFFECTS.mystic[mc.id + ':' + k] || {}).target, this, null, i) })) },
        kept: pl.kept, mulligans: pl.mulligans, prana: this.availablePrana(i),
      };
      if (i === me) {
        out.hand = pl.hand.map((c) => {
          const card = this.C(c.cardId);
          const fx = EFFECTS.cards[c.cardId] || {};
          let target = null;
          if (card.type === 'ce' || card.type === 'bond_ce') target = { type: 'servant', side: 'own', equip: true };
          else if (card.type === 'servant') target = fx.onSummonTarget ? EFFECTS.spec(fx.onSummonTarget, this, null, i) : null;
          else target = EFFECTS.spec(fx.target, this, null, i);
          return { uid: c.uid, cardId: c.cardId, target, payable: card.type === 'leyline' || this.pay(i, R.effectiveCost(card), true) };
        });
        out.deckList = null;
      }
      return out;
    });
    let prompt = null;
    if (this.prompt) {
      prompt = { player: this.prompt.player, title: this.prompt.title, min: this.prompt.min, max: this.prompt.max, confirmText: this.prompt.confirmText, pickText: this.prompt.pickText };
      if (this.prompt.player === me) prompt.options = this.prompt.options;
    }
    return {
      you: me, turn: this.turn, active: this.active, phase: this.phase, winner: this.winner, prompt,
      combat: this.combat && { attackers: this.combat.attackers, blocks: this.combat.blocks, priority: this.combat.priority },
      players, log: this.logs.slice(-40),
    };
  }
}

module.exports = { Game, GameError };
