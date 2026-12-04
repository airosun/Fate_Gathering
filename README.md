# Fate_Gathering

Pages: `/play` (rooms and games), `/decks` (deckbuilder), `/editor` (card editor).

## Playing

Pick **Play vs CPU** on `/play` for a solo game (choose the CPU's starter deck or leave it random), or create a room, share the 4-letter code or invite link, and both players pick a deck: one of the three Mystic Code starter decks, or any legal deck saved in the deckbuilder. Others who join a full room spectate. Refreshing the page keeps your seat.

The server runs the rules (`game/engine.js`) and every card's effect (`game/effects.js`). Card names, costs, ATK/HP and NP charges come from the card editor, so editing those changes the game. Editing a card's *rules text* in the editor does not change what it does; that needs a matching change in `game/effects.js`.

## Deckbuilder

`/decks` builds 40-card decks with the copy limits and 2-color rule checked live. "Start from a starter deck" loads a copy of a starter to tweak. Decks are saved in your browser; use Export/Import to move a deck code between browsers.

Fate/Gathering is an MTG-style online card game with FGO Servants, Craft Essences, Command Seals and Mystic Code starter decks.

## Card editor

`/editor` lists every card. You can:

- filter by type, color and whether art is uploaded, or search
- edit any field and see the card update live
- link art committed to `public/art/` (see `public/art/README.md`); **Match repo art** links every card whose file name matches, or upload art directly (button, drag and drop, or paste). Then frame it with the sliders, by dragging the art, or with the scroll wheel
- create and delete cards, open a Servant's Bond CE and back
- switch to a gallery of every card, and export the full list as JSON

Save with the Save button or Ctrl/Cmd+S.

## Running

```
npm install
npm start          # http://localhost:3000
```

Storage:

- **DATABASE_URL set** (Neon or Render Postgres): cards and images are kept in the `fg_cards` and `fg_images` tables. Use this on Render, because Render's disk is wiped on every deploy.
- **No DATABASE_URL:** stored in `data/local/` (git-ignored). Good for local testing.

The first start fills an empty store from `data/seed.js` (the Set 1 card list). After that, the editor is the source of truth.

Set `EDITOR_KEY` to require a key before edits are saved. The editor asks for it once and remembers it in the browser.
