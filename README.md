# Fate_Gathering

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
