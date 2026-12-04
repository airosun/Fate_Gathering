const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const { createStore } = require('./store');
const fs = require('fs');
const { slug } = require('./data/seed');
const ART_DIR = path.join(__dirname, 'public', 'art');
const IMG_EXT = /\.(png|jpe?g|webp|gif|avif)$/i;

const app = express();
const store = createStore();
const EDITOR_KEY = process.env.EDITOR_KEY || '';

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Writes need the editor key when EDITOR_KEY is set (so a public Render URL can't be edited by anyone).
function requireKey(req, res, next) {
  if (!EDITOR_KEY || req.get('x-editor-key') === EDITOR_KEY) return next();
  res.status(401).json({ error: 'Editor key required' });
}

const wrap = (fn) => (req, res) => fn(req, res).catch((e) => {
  console.error(e);
  res.status(500).json({ error: e.message });
});

app.get('/api/status', (req, res) => res.json({ storage: store.kind, keyRequired: !!EDITOR_KEY }));

// Images committed to the repo under public/art/ (subfolders allowed).
function listArt(dir = ART_DIR, base = '') {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? listArt(path.join(dir, e.name), base + e.name + '/')
      : IMG_EXT.test(e.name) ? ['/art/' + base + e.name] : []);
}
app.get('/api/repo-art', (req, res) => res.json(listArt().sort()));

app.get('/api/cards', wrap(async (req, res) => res.json(await store.list())));

app.post('/api/cards', requireKey, wrap(async (req, res) => {
  const card = req.body || {};
  if (!card.name || !card.type) return res.status(400).json({ error: 'name and type are required' });
  let id = card.type + '-' + slug(card.name);
  for (let n = 2; await store.get(id); n++) id = `${card.type}-${slug(card.name)}-${n}`;
  res.json(await store.upsert({ set: 1, ...card, id, order: Date.now() }));
}));

app.put('/api/cards/:id', requireKey, wrap(async (req, res) => {
  const old = await store.get(req.params.id);
  if (!old) return res.status(404).json({ error: 'Card not found' });
  res.json(await store.upsert({ ...req.body, id: old.id, order: old.order }));
}));

app.delete('/api/cards/:id', requireKey, wrap(async (req, res) => {
  await store.remove(req.params.id);
  res.json({ ok: true });
}));

app.post('/api/cards/:id/image', requireKey,
  express.raw({ type: 'image/*', limit: '12mb' }),
  wrap(async (req, res) => {
    const card = await store.get(req.params.id);
    if (!card) return res.status(404).json({ error: 'Card not found' });
    if (!req.body?.length) return res.status(400).json({ error: 'No image received' });
    await store.putImage(card.id, req.get('content-type'), req.body);
    card.image = { x: 50, y: 50, zoom: 1, ...(card.image || {}), version: Date.now() };
    res.json(await store.upsert(card));
  }));

app.delete('/api/cards/:id/image', requireKey, wrap(async (req, res) => {
  const card = await store.get(req.params.id);
  if (!card) return res.status(404).json({ error: 'Card not found' });
  await store.removeImage(card.id);
  delete card.image;
  res.json(await store.upsert(card));
}));

app.get('/api/images/:id', wrap(async (req, res) => {
  const img = await store.getImage(req.params.id);
  if (!img) return res.status(404).end();
  res.set('Content-Type', img.mime);
  res.set('Cache-Control', 'public, max-age=31536000, immutable'); // URLs carry ?v=version
  res.send(img.bytes);
}));

app.get('/api/export', wrap(async (req, res) => {
  res.set('Content-Disposition', 'attachment; filename="fate-gathering-cards.json"');
  res.json(await store.list());
}));

app.get('/editor', (req, res) => res.sendFile(path.join(__dirname, 'public', 'editor.html')));
app.get('/decks', (req, res) => res.sendFile(path.join(__dirname, 'public', 'decks.html')));
app.get('/play', (req, res) => res.sendFile(path.join(__dirname, 'public', 'play.html')));

const server = http.createServer(app);
const io = new Server(server);
require('./game/rooms')(io, store);

const PORT = process.env.PORT || 3000;
store.init().then(() => {
  server.listen(PORT, () => console.log(`Fate/Gathering on :${PORT} (storage: ${store.kind})`));
}).catch((e) => {
  console.error('Storage failed to start:', e);
  process.exit(1);
});
