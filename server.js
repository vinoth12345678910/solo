import express from 'express';
import { randomUUID, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { query, backend } from './db.js';

const scryptAsync = promisify(scrypt);
const hash = async (pw) => {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await scryptAsync(pw, salt, 64)).toString('hex')}`;
};
const verify = async (pw, stored) => {
  const [salt, key] = stored.split(':');
  const got = await scryptAsync(pw, Buffer.from(salt, 'hex'), 64);
  return timingSafeEqual(got, Buffer.from(key, 'hex'));
};

export const app = express();
app.use(express.json());
app.use(express.static(new URL('./public', import.meta.url).pathname));

const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

const auth = wrap(async (req, res, next) => {
  const token = (req.get('authorization') || '').replace(/^Bearer /, '');
  const [s] = token ? await query('SELECT user_id FROM sessions WHERE token = ?', [token]) : [];
  if (!s) return res.status(401).json({ error: 'unauthorized' });
  req.userId = s.user_id;
  next();
});

const creds = (req, res) => {
  const { email, password } = req.body ?? {};
  if (typeof email !== 'string' || !email.includes('@') || typeof password !== 'string' || password.length < 6) {
    res.status(400).json({ error: 'valid email and password (min 6 chars) required' });
    return null;
  }
  return { email: email.toLowerCase(), password };
};

const newSession = async (userId) => {
  const token = randomBytes(24).toString('hex');
  await query('INSERT INTO sessions (token, user_id) VALUES (?, ?)', [token, userId]);
  return token;
};

app.get('/health', (_req, res) => res.json({ ok: true, db: backend }));

app.post('/api/register', wrap(async (req, res) => {
  const c = creds(req, res); if (!c) return;
  const [dup] = await query('SELECT id FROM users WHERE email = ?', [c.email]);
  if (dup) return res.status(409).json({ error: 'email already registered' });
  const id = randomUUID();
  await query('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)', [id, c.email, await hash(c.password)]);
  res.status(201).json({ token: await newSession(id) });
}));

app.post('/api/login', wrap(async (req, res) => {
  const c = creds(req, res); if (!c) return;
  const [u] = await query('SELECT id, password_hash FROM users WHERE email = ?', [c.email]);
  if (!u || !(await verify(c.password, u.password_hash))) return res.status(401).json({ error: 'invalid credentials' });
  res.json({ token: await newSession(u.id) });
}));

const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
  && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
const badDue = (res) => res.status(400).json({ error: 'due must be a YYYY-MM-DD date or null' });

app.get('/api/todos', auth, wrap(async (req, res) => {
  const rows = await query('SELECT id, title, done, due FROM todos WHERE user_id = ? ORDER BY due IS NULL, due', [req.userId]);
  res.json(rows.map((t) => ({ ...t, done: !!t.done, due: t.due ?? null })));
}));

app.post('/api/todos', auth, wrap(async (req, res) => {
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  if (!title) return res.status(400).json({ error: 'title required' });
  const due = req.body.due ?? null;
  if (due !== null && !isDate(due)) return badDue(res);
  const id = randomUUID();
  await query('INSERT INTO todos (id, user_id, title, due) VALUES (?, ?, ?, ?)', [id, req.userId, title, due]);
  res.status(201).json({ id, title, done: false, due });
}));

app.patch('/api/todos/:id', auth, wrap(async (req, res) => {
  const [t] = await query('SELECT id, title, done, due FROM todos WHERE id = ? AND user_id = ?', [req.params.id, req.userId]);
  if (!t) return res.status(404).json({ error: 'not found' });
  const title = typeof req.body?.title === 'string' && req.body.title.trim() ? req.body.title.trim() : t.title;
  const done = typeof req.body?.done === 'boolean' ? (req.body.done ? 1 : 0) : t.done;
  const due = req.body?.due === undefined ? t.due ?? null : req.body.due;
  if (due !== null && !isDate(due)) return badDue(res);
  await query('UPDATE todos SET title = ?, done = ?, due = ? WHERE id = ? AND user_id = ?', [title, done, due, t.id, req.userId]);
  res.json({ id: t.id, title, done: !!done, due });
}));

app.delete('/api/todos/:id', auth, wrap(async (req, res) => {
  const [t] = await query('SELECT id FROM todos WHERE id = ? AND user_id = ?', [req.params.id, req.userId]);
  if (!t) return res.status(404).json({ error: 'not found' });
  await query('DELETE FROM todos WHERE id = ? AND user_id = ?', [t.id, req.userId]);
  res.status(204).end();
}));

app.use((err, _req, res, _next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'malformed JSON body' });
  console.error(err);
  res.status(500).json({ error: 'internal error' });
});

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`todo-app on :${port} (db: ${backend})`));
}
