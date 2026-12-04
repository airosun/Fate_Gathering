// Set 1 card list for Fate/Gathering.
// Loaded into the card store the first time the server starts with an empty store.
// After that, the editor (/editor) is the source of truth.

const slug = (s) =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

const cards = [];

// [name, class, rarity, color, cost, atk, hp, keywords, text, npName, npCharges, npEffect, bondName, bondEffect]
const servants = [
  // Buster
  ['Artoria Pendragon', 'Saber', 5, 'buster', '4{B}{B}', 5, 5, 'Riding', 'Other Servants you control get +1 ATK.', 'Excalibur', 3, 'Deal 5 damage, split however you choose among enemy Servants and the enemy Master.', 'Crown of the Stars', 'After Excalibur, your other Servants get +1 ATK until end of turn.'],
  ['Gilgamesh', 'Archer', 5, 'buster', '4{B}{B}', 5, 4, '', 'Once per turn, pay 1 Prana: deal 1 damage to a target Servant.', 'Enuma Elish', 3, 'Deal 4 damage to each enemy Servant. Pierce.', "Key of the King's Law", 'When summoned, he gains 2 NP charges.'],
  ['Iskandar', 'Rider', 5, 'buster', '4{B}{B}', 5, 5, 'Riding', 'When he attacks, create an attacking 1/1 Soldier token.', 'Ionioi Hetairoi', 3, 'Create three 2/2 Soldier tokens. They can attack this turn.', 'Gordian Knot', 'Your Soldier tokens get +1/+1.'],
  ['Mordred', 'Saber', 5, 'buster', '4{B}{B}', 6, 4, '', 'Critical when attacking alone.', 'Clarent Blood Arthur', 3, 'Deal 6 damage to a Servant and 2 damage to its Master.', 'Who Am I?', 'When she defeats a Servant, she gains 1 NP charge.'],
  ['Heracles', 'Berserker', 4, 'buster', '3{B}{B}', 6, 6, 'Guts', 'Regains Guts at the start of your next turn (twice per game).', 'Nine Lives', 3, 'Deal 2 damage to a target Servant, 3 times.', 'Castle of Snow', '+0/+2.'],
  ['Charles-Henri Sanson', 'Assassin', 2, 'buster', '2{B}', 3, 2, '', 'Deals +1 damage to damaged Servants.', 'La Mort Espoir', 3, 'Destroy a target Servant with 3 or less HP.', 'My Life is Abominable', 'La Mort Espoir costs 2 charges.'],
  ['Eric Bloodaxe', 'Berserker', 2, 'buster', '2{B}', 3, 3, '', 'Gets +1 ATK while damaged.', 'Bloodbath Crown', 3, 'Deal 4 damage to a target Servant. Eric takes 1 damage.', 'Blood-Sucking Axe', 'When he deals damage, your Master gains 1 HP.'],
  ['Edward Teach', 'Rider', 2, 'buster', '2{B}', 3, 2, '', 'When he damages the enemy Master, draw a card.', "Queen Anne's Revenge", 3, 'Deal 2 damage to each enemy Servant.', 'The Glory of the Past', '+1 ATK.'],
  ['Leonidas I', 'Lancer', 2, 'buster', '2{B}', 2, 4, 'Taunt', '', 'Thermopylae Enomotia', 3, 'Your Servants get +0/+2 until your next turn.', 'Thermopylae', '+1 ATK while blocking.'],
  ['Arash', 'Archer', 1, 'buster', '1{B}', 2, 1, '', 'When defeated, deal 1 damage to each enemy Servant.', 'Stella', 2, 'Deal 3 damage to each enemy Servant, then Arash is defeated.', 'Holy Devotion', 'Stella also deals 2 damage to the enemy Master.'],
  ['Spartacus', 'Berserker', 1, 'buster', '1{B}', 2, 3, '', 'Each time he survives damage, he gets +1 ATK until end of turn.', 'Crying Warmonger', 3, 'Deal damage equal to his ATK to a target Servant.', 'Insurrection', 'Each time he survives damage, he permanently gets +0/+1.'],
  // Arts
  ["Jeanne d'Arc", 'Ruler', 5, 'arts', '4{A}{A}', 3, 6, 'Taunt', "Your other Servants can't be targeted by enemy Spells.", 'Luminosité Eternelle', 3, 'Your Servants get Invincible. Remove their debuffs.', 'Revelation from Heaven', 'At the start of your turn, your Master gains 1 HP.'],
  ['EMIYA', 'Archer', 4, 'arts-buster', '3{A/B}', 4, 3, '', 'Counts as Arts and Buster. Projection: each time he fires his NP, choose Arts mode or Buster mode.', 'Unlimited Blade Works', 3, 'Arts mode: deal 1 damage to each enemy Servant, then draw a card for each Servant this defeats.\nBuster mode: deal 4 damage to a target Servant, +1 for each CE you control.', 'Hunter of the Red Plains', 'After an NP in one mode, his next NP in the other mode costs 1 fewer charge.'],
  ['Medea', 'Caster', 3, 'arts', '2{A}', 2, 3, '', 'When summoned, draw a card.\nPay 1 Prana, exhaust her: remove a CE from a target Servant.', 'Rule Breaker', 2, 'Destroy a target CE or Bounded Field.', "Hecate's Staff", 'Rule Breaker also draws a card.'],
  ['Mash Kyrielight', 'Shielder', 3, 'arts', '2{A}', 1, 5, 'Taunt', 'Takes 1 less combat damage.', 'Lord Chaldeas', 3, 'Your Servants get Invincible.', 'The Back of the Venerated Cross', 'Lord Chaldeas also gives your Servants +0/+1 until your next turn.'],
  ['Georgios', 'Rider', 2, 'arts', '2{A}', 2, 4, 'Riding, Taunt', '', 'Ascalon', 3, 'Deal 3 damage to a target Servant, or 6 if it has Riding.', 'What Can Be Left Behind', 'When Georgios is defeated, a target Servant you control gains Taunt and +0/+2.'],
  ['Musashibou Benkei', 'Lancer', 2, 'arts', '2{A}', 2, 3, 'Taunt', '', 'Five Hundred Arhats', 3, 'Stun a target enemy Servant.', 'Encounter at Gojou Ouhashi', '+0/+2.'],
  ['William Shakespeare', 'Caster', 2, 'buster', '2{B}', 1, 3, '', 'When summoned, a target Servant gains 1 NP charge.', 'First Folio', 3, 'Stun a target enemy Servant and deal 2 damage to it.', 'Profoundly Conducive', 'First Folio costs 2 charges.'],
  ['Hans Christian Andersen', 'Caster', 2, 'arts', '1{A}', 1, 2, '', 'Exhaust: draw a card, then discard a card.', 'Märchen Meines Lebens', 3, 'Your Servants gain 1 NP charge and +0/+1.', 'To My Darling', 'At the start of your turn, look at your top card. You may put it on the bottom.'],
  ['Phantom of the Opera', 'Assassin', 2, 'arts', '2{A}', 2, 2, 'Evade', '', 'Christine, Christine', 3, 'Deal 2 damage to each enemy Servant. They get −1 ATK until end of turn.', 'Desecrated Mask of Death', '+1 ATK.'],
  ['Caligula', 'Berserker', 2, 'arts', '2{A}', 3, 3, '', 'Must attack each turn if able.', 'Flucticulus Diana', 3, 'Stun each enemy Servant with 2 or less ATK.', 'Love is Not Here', '+1 ATK.'],
  ['Wolfgang Amadeus Mozart', 'Caster', 1, 'arts', '1{A}', 1, 2, '', 'When summoned, a target Servant gains 1 NP charge.', 'Requiem for Death', 3, 'Enemy Servants get −1 ATK until your next turn.', 'Haydn Quartets', 'Requiem for Death also draws a card.'],
  ['Mata Hari', 'Assassin', 1, 'arts', '1{A}', 1, 2, '', 'Exhaust: a target enemy Servant gets −1 ATK until end of turn.', 'Mata Hari', 3, 'Charm a target enemy Servant with 3 or less ATK.', 'Priceless Jewels', 'Her NP can Charm any Servant.'],
  ['Asterios', 'Berserker', 1, 'arts', '1{A}', 2, 3, 'Taunt', '', 'Chaos Labyrinth', 3, 'Enemy Servants get −2 ATK until your next turn.', "Ariadne's Thread", '+1/+1.'],
  // Quick
  ['Jack the Ripper', 'Assassin', 5, 'quick', '3{Q}{Q}', 4, 4, 'Evade', 'Deals +2 damage to damaged Servants.', 'Maria the Ripper', 2, 'Deal 5 damage to a target Servant. Ignore Defense.', 'The Misty Night of London', 'She regains Evade at the start of your turn.'],
  ['Astolfo', 'Rider', 4, 'quick', '2{Q}{Q}', 3, 3, 'Riding, Evade', 'When he blocks, Stun the attacker.', 'Trap of Argalia', 2, 'Stun up to two enemy Servants.', 'Otherworldly Phantom Horse', '+1 ATK while attacking.'],
  ['Atalanta', 'Archer', 4, 'quick', '2{Q}{Q}', 3, 3, '', "Can attack the turn she's summoned.", 'Phoebus Catastrophe', 2, 'Deal 2 damage to each enemy Servant.', 'The Golden Apple', 'Phoebus Catastrophe deals 3 damage instead.'],
  ['Medusa', 'Rider', 3, 'quick', '2{Q}', 3, 3, 'Riding', 'When summoned, Stun a target enemy Servant with 3 or less ATK.', 'Bellerophon', 2, 'Deal 4 damage to a Servant or Master.', 'Shapeless Island', 'After Bellerophon, she gains Evade.'],
  ['Cu Chulainn', 'Lancer', 3, 'quick', '2{Q}', 3, 3, 'Guts, Evade', '', 'Gae Bolg', 2, "Destroy a target Servant with 3 or less HP. It can't use Guts.", 'Shooting Star of Prophecy', 'Gae Bolg can target a Servant with 4 or less HP.'],
  ['Hassan of the Cursed Arm', 'Assassin', 2, 'quick', '1{Q}', 2, 1, '', "Can't be blocked by Servants with 4 or more ATK.", 'Zabaniya', 2, 'Deal 3 damage to a target Servant.', "Shaytan's Arm", 'Zabaniya ignores Guts.'],
  ['Sasaki Kojiro', 'Assassin', 1, 'quick', '1{Q}', 2, 2, 'Evade', '', 'Tsubame Gaeshi', 2, 'Deal 1 damage to a target Servant 3 times. Pierce.', 'Heaven Among the Mountains', 'He regains Evade at the start of your turn.'],
];

for (const [name, cls, rarity, color, cost, atk, hp, keywords, text, npName, npCharges, npEffect, bondName, bondEffect] of servants) {
  const id = 'servant-' + slug(name);
  cards.push({ id, type: 'servant', set: 1, name, class: cls, rarity, color, cost, atk, hp, keywords, text, npName, npCharges, npEffect });
  cards.push({ id: 'bond-' + slug(bondName), type: 'bond_ce', set: 1, name: bondName, color: color, cost: '', servant: id, text: `Only ${name} can equip this.\n${bondEffect}` });
}

const simple = (type, list) => {
  for (const [name, color, cost, text] of list) {
    cards.push({ id: type + '-' + slug(name), type, set: 1, name, color, cost, text });
  }
};

simple('leyline', [
  ['Buster Leyline', 'buster', '', 'Exhaust: add {B}.'],
  ['Arts Leyline', 'arts', '', 'Exhaust: add {A}.'],
  ['Quick Leyline', 'quick', '', 'Exhaust: add {Q}.'],
  ['Chaldea Leyline', 'colorless', '', 'Comes in exhausted.\nExhaust: add 1 Prana of any color.\nMax 2 per deck.'],
]);

simple('ce', [
  ['Kaleidoscope', 'colorless', '3', 'When equipped, the Servant gains 3 NP charges.'],
  ['Prisma Cosmos', 'arts', '2', 'At the start of your turn, the equipped Servant gains 1 NP charge.'],
  ['Formal Craft', 'arts', '2', "The equipped Servant's Arts NP effects are +1 (one more damage, card or target)."],
  ['Imaginary Around', 'quick', '2', 'The equipped Servant has Critical.'],
  ['Aerial Drive', 'quick', '2', 'The equipped Servant has Riding. Its Quick NP costs 1 fewer charge (minimum 1).'],
  ["Heaven's Feel", 'buster', '2', "The equipped Servant's NP deals +2 damage."],
  ['The Black Grail', 'buster', '3', "The equipped Servant's NP deals +3 damage. It has Burn."],
  ['Limited/Zero Over', 'colorless', '2', 'The equipped Servant gets +2 ATK, and its NP deals +1 damage.'],
  ['Iron-Willed Training', 'colorless', '1', 'The equipped Servant has Evade.'],
  ['Golden Sumo', 'colorless', '1', 'The equipped Servant gets +1/+2.'],
]);

simple('command_code', [
  ['Emergency Evasion', 'quick', '{Q}', 'A target Servant gains Evade.'],
  ['Mana Transfer', 'arts', '{A}', 'A target Servant gains 1 NP charge. Draw a card.'],
  ['Instinct', 'quick', '{Q}', 'A target Servant gets +2 ATK until end of turn.'],
  ['Battle Continuation', 'buster', '1{B}', 'A target Servant gains Guts until end of turn.'],
  ['Defense Up', 'arts', '1{A}', 'A target Servant gets +0/+3 until end of turn.'],
  ['Disenchant', 'colorless', '1', 'Destroy a target CE.'],
]);

simple('spell', [
  ['Summoning Circle', 'colorless', '2', 'Search your deck for a 3★ or lower Servant, reveal it and put it in your hand.'],
  ['Saint Quartz', 'arts', '2{A}', 'Draw 2 cards.'],
  ['Holy Grail', 'colorless', '3', 'A target Servant you control permanently gets +2/+2.'],
  ['Golden Fruit', 'colorless', '1', 'Gain 3 Prana this turn only.'],
  ['Magecraft: Gandr', 'buster', '1{B}', 'Deal 3 damage to a target Servant.'],
  ['Reinforcement', 'quick', '{Q}', "A target Servant gets +1 ATK and can attack this turn even if it's Manifesting."],
]);

simple('bounded_field', [
  ['Territory Creation', 'arts', '2{A}', 'Your Casters get +1 HP and gain 1 extra NP charge whenever they gain charge.'],
  ['Singularity F: Fuyuki', 'buster', '2{B}', 'At the start of each turn, each Servant takes 1 damage.\nYour Buster Servants get +1 ATK.'],
  ['Chaldea Security', 'colorless', '1', 'Once per turn, when an enemy Servant attacks you, you may Stun it. Then destroy this.'],
]);

const mysticCodes = [
  ['Chaldea Combat Uniform', 'buster', 'Buster / Quick aggro', [
    ['Attack Order', 3, 'Your attacking Servants get +1 ATK until end of turn.'],
    ['Gandr', 4, 'Stun a target enemy Servant.'],
    ['Order Change', 5, "Return a Servant you control to your hand, then put a Servant from your hand with equal or lower cost into play. It isn't Manifesting."],
  ]],
  ['Atlas Academy Uniform', 'arts', 'Arts NP engine', [
    ['Charge', 4, 'A target Servant gains 2 NP charges.'],
    ['Reinforce', 2, 'A target Servant gets +0/+2 until end of turn.'],
    ['Insight', 3, 'Draw a card, then put a card from your hand on the bottom of your deck.'],
  ]],
  ["Mage's Association Uniform", 'quick', 'Quick tempo (beginner)', [
    ['First Aid', 3, 'Your Master gains 3 HP.'],
    ['Swift Step', 3, 'A target Servant gains Evade.'],
    ['Quick Hands', 4, "A target Quick Servant gains 1 NP charge and can attack this turn even if it's Manifesting."],
  ]],
];
for (const [name, color, theme, skills] of mysticCodes) {
  cards.push({
    id: 'mystic-' + slug(name), type: 'mystic_code', set: 1, name, color, cost: '', theme,
    skills: skills.map(([n, cd, effect]) => ({ name: n, cooldown: cd, effect })),
    text: 'Starts in play. Using a skill costs no Prana and puts it on cooldown.',
  });
}

module.exports = { cards, slug };
