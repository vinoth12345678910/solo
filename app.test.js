import { test } from 'node:test';
import assert from 'node:assert/strict';
process.env.SQLITE_PATH = `/tmp/todo-test-${process.pid}.db`;
const { app } = await import('./server.js');

const srv = app.listen(0);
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
  assert.deepEqual((await call('GET', '/api/todos', null, a)).body, [{ id: t.id, title: 'milk', done: false }]);
  assert.deepEqual((await call('GET', '/api/todos', null, b)).body, []);
  assert.equal((await call('PATCH', `/api/todos/${t.id}`, { done: true }, b)).status, 404);
  assert.equal((await call('PATCH', `/api/todos/${t.id}`, { done: true }, a)).body.done, true);
  assert.equal((await call('DELETE', `/api/todos/${t.id}`, null, a)).status, 204);
  assert.deepEqual((await call('GET', '/api/todos', null, a)).body, []);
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
  srv.close();
});
