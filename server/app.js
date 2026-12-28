const express = require('express');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { DatabaseSync } = require('node:sqlite');
const { startEngine } = require('./engine');

const scrypt = promisify(crypto.scrypt);
const sha = text => crypto.createHash('sha256').update(text).digest('hex');
// Each bid's hash covers its contents and the previous hash, forming a chain.
const linkHash = (prev, b) => sha(JSON.stringify([prev, b.id, b.auction_id, b.user_id, b.max, b.placed]));

function verifyLog(db) {
  let prev = '';
  let count = 0;
  for (const b of db.prepare('SELECT * FROM bids ORDER BY id').all()) {
    if (b.hash !== linkHash(prev, b)) return { ok: false, count, brokenAt: b.id };
    prev = b.hash;
    count++;
  }
  return { ok: true, count };
}

const isAmount = n => Number.isSafeInteger(n) && n > 0 && n <= 1e11; // paise

async function createApp(dbFile = 'auction.db') {
  const db = new DatabaseSync(dbFile);
  db.exec(`PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL, password TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS auctions(id INTEGER PRIMARY KEY, seller_id INTEGER NOT NULL REFERENCES users(id),
      title TEXT NOT NULL, start INTEGER NOT NULL, step INTEGER NOT NULL, reserve INTEGER NOT NULL, ends INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS bids(id INTEGER PRIMARY KEY, auction_id INTEGER NOT NULL REFERENCES auctions(id),
      user_id INTEGER NOT NULL REFERENCES users(id), max INTEGER NOT NULL, placed INTEGER NOT NULL);`);

  if (!db.prepare('PRAGMA table_info(auctions)').all().some(c => c.name === 'category'))
    db.exec("ALTER TABLE auctions ADD COLUMN category TEXT NOT NULL DEFAULT 'Other'");

  // Databases from before the log existed are chained once, as they stand now.
  if (!db.prepare('PRAGMA table_info(bids)').all().some(c => c.name === 'hash')) {
    db.exec('ALTER TABLE bids ADD COLUMN hash TEXT');
    let prev = '';
    for (const b of db.prepare('SELECT * FROM bids ORDER BY id').all()) {
      prev = linkHash(prev, b);
      db.prepare('UPDATE bids SET hash=? WHERE id=?').run(prev, b.id);
    }
  }
  if (!verifyLog(db).ok) console.warn('WARNING: the bid log has been altered.');

  const engine = startEngine();
  const state = new Map(); // auction id -> latest engine reply

  // The database is the record; the heap is rebuilt from it on every start.
  for (const a of db.prepare('SELECT * FROM auctions ORDER BY id').all()) {
    state.set(a.id, await engine.send('OPEN', a.id, a.start, a.step, a.reserve));
    for (const b of db.prepare('SELECT * FROM bids WHERE auction_id=? ORDER BY id').all(a.id))
      state.set(a.id, await engine.send('BID', a.id, b.user_id, b.max));
  }

  // Writes run one at a time, so two bids can never act on the same old price.
  let queue = Promise.resolve();
  const inTurn = job => { const run = queue.then(job); queue = run.catch(() => {}); return run; };

  const app = express();
  app.use(express.json({ limit: '10kb' }));
  // CSRF defence: other sites cannot send this header without permission.
  app.use((req, res, next) => req.method === 'GET' || req.get('x-requested-with') === 'auction'
    ? next() : res.status(403).json({ error: 'Forbidden' }));
  app.use((req, res, next) => {
    req.token = /(?:^|; )sid=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];
    req.user = req.token && db.prepare(`SELECT u.id,u.name FROM sessions s JOIN users u ON u.id=s.user_id
      WHERE s.token=? AND s.expires>?`).get(sha(req.token), Date.now());
    next();
  });
  const signedIn = (req, res, next) => req.user ? next() : res.status(401).json({ error: 'Log in first' });
  const bad = (res, error, code = 400) => res.status(code).json({ error });

  function openSession(res, user) {
    const token = crypto.randomBytes(32).toString('hex');
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(sha(token), user.id, Date.now() + 864e5);
    res.cookie('sid', token, { httpOnly: true, sameSite: 'strict', maxAge: 864e5,
      secure: process.env.NODE_ENV === 'production' });
    res.json({ id: user.id, name: user.name });
  }

  app.post('/api/register', async (req, res) => {
    const { name, email, password } = req.body || {};
    if (![name, email, password].every(v => typeof v === 'string') || !name.trim() || !email.includes('@')
        || password.length < 8 || password.length > 100) return bad(res, 'Name, email and an 8+ character password are required');
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = `${salt}:${(await scrypt(password, salt, 64)).toString('hex')}`;
    try {
      const r = db.prepare('INSERT INTO users(name,email,password) VALUES(?,?,?)').run(name.trim(), email.trim().toLowerCase(), hash);
      openSession(res, { id: Number(r.lastInsertRowid), name: name.trim() });
    } catch { bad(res, 'That email is already registered', 409); }
  });

  const failures = new Map(); // email -> { count, until }
  app.post('/api/login', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const record = failures.get(email);
    if (record?.count >= 5 && record.until > Date.now()) return bad(res, 'Too many attempts. Try again in 15 minutes', 429);
    const user = db.prepare('SELECT * FROM users WHERE email=?').get(email);
    const [salt, hash] = user ? user.password.split(':') : ['none', '00'.repeat(64)];
    const given = await scrypt(String(req.body?.password || ''), salt, 64);
    if (!crypto.timingSafeEqual(given, Buffer.from(hash, 'hex'))) {
      const count = record && record.until > Date.now() ? record.count + 1 : 1;
      failures.set(email, { count, until: Date.now() + 9e5 });
      return bad(res, 'Email or password is incorrect', 401);
    }
    failures.delete(email);
    openSession(res, user);
  });

  app.post('/api/logout', signedIn, (req, res) => {
    db.prepare('DELETE FROM sessions WHERE token=?').run(sha(req.token));
    res.clearCookie('sid').json({ ok: true });
  });

  // Never expose anyone's maximum bid.
  const view = (a, user) => {
    const s = state.get(a.id);
    const bid = !!user && !!db.prepare('SELECT 1 FROM bids WHERE auction_id=? AND user_id=?').get(a.id, user.id);
    return { id: a.id, title: a.title, category: a.category, step: a.step, bid, ends: a.ends, price: s.price, open: a.ends > Date.now(),
      reserveMet: s.reserveMet, leading: !!user && s.leader === user.id, mine: !!user && a.seller_id === user.id };
  };

  // Returns only the result: published hashes could be used to guess private maximums.
  app.get('/api/log/verify', (req, res) => res.json(verifyLog(db)));

  app.get('/api/me', (req, res) => res.json(req.user || null));

  app.get('/api/auctions', (req, res) =>
    res.json(db.prepare('SELECT * FROM auctions ORDER BY ends').all().map(a => view(a, req.user))));

  app.post('/api/auctions', signedIn, (req, res) => inTurn(async () => {
    const { title, start, step, reserve = 0, hours } = req.body || {};
    const category = ['Antiques', 'Furniture', 'Books', 'Electronics'].includes(req.body?.category) ? req.body.category : 'Other';
    if (typeof title !== 'string' || !title.trim() || title.length > 100 || !isAmount(start) || !isAmount(step)
        || !(reserve === 0 || isAmount(reserve)) || !(hours > 0 && hours <= 168)) return bad(res, 'Check the auction details');
    const id = Number(db.prepare('SELECT COALESCE(MAX(id),0)+1 AS id FROM auctions').get().id);
    if (id >= 1024) return bad(res, 'Auction limit reached');
    const reply = await engine.send('OPEN', id, start, step, reserve);
    if (!reply.ok) return bad(res, 'The engine rejected this auction');
    db.prepare('INSERT INTO auctions(id,seller_id,title,start,step,reserve,ends,category) VALUES(?,?,?,?,?,?,?,?)')
      .run(id, req.user.id, title.trim(), start, step, reserve, Date.now() + Math.round(hours * 36e5), category);
    state.set(id, reply);
    res.status(201).json({ id });
  }).catch(() => bad(res, 'Could not create the auction', 500)));

  app.post('/api/auctions/:id/bids', signedIn, (req, res) => inTurn(async () => {
    const a = db.prepare('SELECT * FROM auctions WHERE id=?').get(Number(req.params.id) || 0);
    if (!a) return bad(res, 'Auction not found', 404);
    if (a.seller_id === req.user.id) return bad(res, 'You cannot bid on your own auction', 403);
    if (a.ends <= Date.now()) return bad(res, 'This auction has ended', 409);
    const max = req.body?.max;
    if (!isAmount(max)) return bad(res, 'Enter a valid amount');
    const reply = await engine.send('BID', a.id, req.user.id, max);
    if (!reply.ok) return bad(res, 'Your maximum is too low', 409);
    const last = db.prepare('SELECT id,hash FROM bids ORDER BY id DESC LIMIT 1').get();
    const bid = { id: last ? last.id + 1 : 1, auction_id: a.id, user_id: req.user.id, max, placed: Date.now() };
    db.prepare('INSERT INTO bids(id,auction_id,user_id,max,placed,hash) VALUES(?,?,?,?,?,?)')
      .run(bid.id, bid.auction_id, bid.user_id, bid.max, bid.placed, linkHash(last?.hash ?? '', bid));
    state.set(a.id, reply);
    res.json(view(a, req.user));
  }).catch(() => bad(res, 'Could not place the bid', 500)));

  app.use(express.static(require('node:path').join(__dirname, '..', 'web', 'dist')));
  app.db = db;
  app.close = () => { engine.stop(); db.close(); };
  return app;
}
module.exports = { createApp };
