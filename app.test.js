import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { rmSync } from 'node:fs';
process.env.SQLITE_PATH = `/tmp/todo-test-${process.pid}.db`;
const { app } = await import('./server.js');

const srv = app.listen(0);
after(() => srv.close());
const base = `http://localhost:${srv.address().port}`;
const call = async (m, p, b, t) => {
  const r = await fetch(base + p, { method: m, headers: { 'content-type': 'application/json', ...(t && { authorization: `Bearer ${t}` }) }, body: b && JSON.stringify(b) });
  return { status: r.status, body: r.status === 204 ? null : await r.json() };
};

test('register, todo CRUD, user isolation', async () => {
  const a = (await call('POST', '/api/register', { email: 'a@x.com', password: 'secret1' })).body.token;
  const b = (await call('POST', '/api/register', { email: 'b@x.com', password: 'secret2' })).body.token;
  assert.equal((await call('POST', '/api/register', { email: 'a@x.com', password: 'secret1' })).status, 409);
  assert.equal((await call('GET', '/api/todos')).status, 401);

  const t = (await call('POST', '/api/todos', { title: 'milk' }, a)).body;
  assert.deepEqual((await call('GET', '/api/todos', null, a)).body, [{ id: t.id, title: 'milk', done: false, due: null }]);
  assert.deepEqual((await call('GET', '/api/todos', null, b)).body, []);
  assert.equal((await call('PATCH', `/api/todos/${t.id}`, { done: true }, b)).status, 404);
  assert.equal((await call('PATCH', `/api/todos/${t.id}`, { done: true }, a)).body.done, true);
  assert.equal((await call('DELETE', `/api/todos/${t.id}`, null, a)).status, 204);
  assert.deepEqual((await call('GET', '/api/todos', null, a)).body, []);
});

test('due dates are stored, sorted soonest first with undated last, and editable', async () => {
  const u = (await call('POST', '/api/register', { email: 'due@x.com', password: 'secret3' })).body.token;
  const none = (await call('POST', '/api/todos', { title: 'someday' }, u)).body;
  const late = (await call('POST', '/api/todos', { title: 'late', due: '2027-03-01' }, u)).body;
  const soon = (await call('POST', '/api/todos', { title: 'soon', due: '2027-01-05' }, u)).body;
  assert.equal(none.due, null);
  assert.equal(soon.due, '2027-01-05');
  assert.deepEqual((await call('GET', '/api/todos', null, u)).body.map((t) => t.title), ['soon', 'late', 'someday']);

  assert.equal((await call('PATCH', `/api/todos/${none.id}`, { due: '2026-12-31' }, u)).body.due, '2026-12-31');
  assert.equal((await call('PATCH', `/api/todos/${none.id}`, { done: true }, u)).body.due, '2026-12-31');
  assert.equal((await call('PATCH', `/api/todos/${late.id}`, { due: null }, u)).body.due, null);
  assert.deepEqual((await call('GET', '/api/todos', null, u)).body.map((t) => [t.title, t.due]),
    [['someday', '2026-12-31'], ['soon', '2027-01-05'], ['late', null]]);
});

test('rejects a due that is not a real YYYY-MM-DD date', async () => {
  const u = (await call('POST', '/api/register', { email: 'bad@x.com', password: 'secret4' })).body.token;
  for (const due of ['2027-02-30', '2027-13-01', '01/05/2027', '2027-1-5', '', 20270105, true]) {
    assert.equal((await call('POST', '/api/todos', { title: 'x', due }, u)).status, 400, String(due));
  }
  const t = (await call('POST', '/api/todos', { title: 'x', due: '2027-01-05' }, u)).body;
  assert.equal((await call('PATCH', `/api/todos/${t.id}`, { due: 'tomorrow' }, u)).status, 400);
  assert.equal((await call('GET', '/api/todos', null, u)).body[0].due, '2027-01-05');
});

test('startup adds the due column to a database made before it existed', () => {
  const file = `/tmp/todo-old-${process.pid}.db`;
  const old = new DatabaseSync(file);
  old.exec(`CREATE TABLE todos (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, title TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0);
    INSERT INTO todos (id, user_id, title) VALUES ('t1', 'u1', 'old');`);
  old.close();
  try {
    for (let i = 0; i < 2; i++) {
      execFileSync(process.execPath, ['--input-type=module', '-e', "await import('./db.js')"],
        { cwd: import.meta.dirname, env: { ...process.env, SQLITE_PATH: file } });
    }
    const db = new DatabaseSync(file);
    assert.deepEqual({ ...db.prepare('SELECT title, due FROM todos').get() }, { title: 'old', due: null });
    db.close();
  } finally {
    rmSync(file, { force: true });
  }
});

test('malformed JSON is a 400, even without a token', async () => {
  for (const path of ['/api/register', '/api/login', '/api/todos']) {
    const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' });
    assert.equal(r.status, 400, path);
  }
});

test('login', async () => {
  assert.equal((await call('POST', '/api/login', { email: 'a@x.com', password: 'wrong11' })).status, 401);
  assert.equal((await call('POST', '/api/login', { email: 'a@x.com', password: 'secret1' })).status, 200);
});
