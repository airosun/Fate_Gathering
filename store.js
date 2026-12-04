// Card + image storage.
// With DATABASE_URL set (Neon / Render Postgres), everything lives in Postgres so it survives redeploys.
// Without it, cards go to data/local/cards.json and images to data/local/images/ (fine for local dev).

const fs = require('fs');
const path = require('path');
const seed = require('./data/seed');

function sortCards(list) {
  const typeOrder = ['servant', 'bond_ce', 'ce', 'command_code', 'spell', 'bounded_field', 'leyline', 'mystic_code'];
  return list.sort((a, b) =>
    typeOrder.indexOf(a.type) - typeOrder.indexOf(b.type) ||
    (a.order ?? 0) - (b.order ?? 0) ||
    a.name.localeCompare(b.name));
}

function withOrder(cards) {
  return cards.map((c, i) => ({ ...c, order: i }));
}

class FileStore {
  constructor(dir) {
    this.dir = dir;
    this.imgDir = path.join(dir, 'images');
    this.file = path.join(dir, 'cards.json');
  }
  async init() {
    fs.mkdirSync(this.imgDir, { recursive: true });
    if (!fs.existsSync(this.file)) this._write(withOrder(seed.cards));
    this.kind = 'local files';
  }
  _read() { return JSON.parse(fs.readFileSync(this.file, 'utf8')); }
  _write(cards) { fs.writeFileSync(this.file, JSON.stringify(cards, null, 2)); }
  async list() { return sortCards(this._read()); }
  async get(id) { return this._read().find((c) => c.id === id) || null; }
  async upsert(card) {
    const cards = this._read();
    const i = cards.findIndex((c) => c.id === card.id);
    if (i >= 0) cards[i] = card; else cards.push(card);
    this._write(cards);
    return card;
  }
  async remove(id) {
    this._write(this._read().filter((c) => c.id !== id));
    await this.removeImage(id);
  }
  async putImage(id, mime, bytes) {
    fs.writeFileSync(path.join(this.imgDir, id + '.bin'), bytes);
    fs.writeFileSync(path.join(this.imgDir, id + '.mime'), mime);
  }
  async getImage(id) {
    const f = path.join(this.imgDir, id + '.bin');
    if (!fs.existsSync(f)) return null;
    return { mime: fs.readFileSync(path.join(this.imgDir, id + '.mime'), 'utf8'), bytes: fs.readFileSync(f) };
  }
  async removeImage(id) {
    for (const ext of ['.bin', '.mime']) {
      const f = path.join(this.imgDir, id + ext);
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  }
}

class PgStore {
  constructor(url) {
    const { Pool } = require('pg');
    this.pool = new Pool({ connectionString: url, ssl: { rejectUnauthorized: false } });
  }
  async init() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS fg_cards (
        id TEXT PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMPTZ DEFAULT now());
      CREATE TABLE IF NOT EXISTS fg_images (
        card_id TEXT PRIMARY KEY, mime TEXT NOT NULL, bytes BYTEA NOT NULL, updated_at TIMESTAMPTZ DEFAULT now());`);
    const { rows } = await this.pool.query('SELECT count(*)::int AS n FROM fg_cards');
    if (rows[0].n === 0) for (const c of withOrder(seed.cards)) await this.upsert(c);
    this.kind = 'Postgres';
  }
  async list() {
    const { rows } = await this.pool.query('SELECT data FROM fg_cards');
    return sortCards(rows.map((r) => r.data));
  }
  async get(id) {
    const { rows } = await this.pool.query('SELECT data FROM fg_cards WHERE id = $1', [id]);
    return rows[0]?.data || null;
  }
  async upsert(card) {
    await this.pool.query(
      `INSERT INTO fg_cards (id, data, updated_at) VALUES ($1, $2, now())
       ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`, [card.id, card]);
    return card;
  }
  async remove(id) {
    await this.pool.query('DELETE FROM fg_cards WHERE id = $1', [id]);
    await this.removeImage(id);
  }
  async putImage(id, mime, bytes) {
    await this.pool.query(
      `INSERT INTO fg_images (card_id, mime, bytes, updated_at) VALUES ($1, $2, $3, now())
       ON CONFLICT (card_id) DO UPDATE SET mime = EXCLUDED.mime, bytes = EXCLUDED.bytes, updated_at = now()`,
      [id, mime, bytes]);
  }
  async getImage(id) {
    const { rows } = await this.pool.query('SELECT mime, bytes FROM fg_images WHERE card_id = $1', [id]);
    return rows[0] || null;
  }
  async removeImage(id) {
    await this.pool.query('DELETE FROM fg_images WHERE card_id = $1', [id]);
  }
}

function createStore() {
  return process.env.DATABASE_URL
    ? new PgStore(process.env.DATABASE_URL)
    : new FileStore(path.join(__dirname, 'data', 'local'));
}

module.exports = { createStore };
