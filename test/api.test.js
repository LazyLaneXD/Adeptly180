'use strict';
process.env.DATA_FILE = ':memory:';
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const server = require('../server');

let base;
before(() => new Promise((r) => server.listen(0, () => { base = 'http://localhost:' + server.address().port; r(); })));
after(() => server.close());

async function call(method, path, body, token) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json() };
}
const signup = async (name, email) => (await call('POST', '/api/session', { name, email })).json;

test('requires auth and validates sessions', async () => {
  assert.strictEqual((await call('GET', '/api/docs')).status, 401);
  assert.strictEqual((await call('POST', '/api/session', { name: 'A', email: 'bad' })).status, 400);
});

test('create, edit and list documents; other users cannot see them', async () => {
  const a = await signup('Ann', 'ann@example.com');
  const b = await signup('Bob', 'bob@example.com');
  const { json } = await call('POST', '/api/docs', { type: 'otdf' }, a.token);
  const id = json.doc.id;
  const put = await call('PUT', '/api/docs/' + id, { title: 'Hi', html: '<p>hello</p>' }, a.token);
  assert.strictEqual(put.json.doc.rev, 2);
  const got = await call('GET', `/api/docs/${id}?since=2`, null, a.token);
  assert.strictEqual(got.json.unchanged, true);
  assert.strictEqual((await call('GET', '/api/docs/' + id, null, b.token)).status, 404);
  assert.strictEqual((await call('GET', '/api/docs?type=otdf', null, a.token)).json.docs.length, 1);
  assert.strictEqual((await call('GET', '/api/docs?type=opdf', null, a.token)).json.docs.length, 0);
});

test('invite flow lets a friend join and edit; only owner deletes', async () => {
  const a = await signup('Ann', 'ann@example.com');
  const b = await signup('Bob', 'bob@example.com');
  const { json } = await call('POST', '/api/docs', { type: 'opdf' }, a.token);
  const id = json.doc.id;
  const inv = await call('POST', `/api/docs/${id}/invite`, { friendName: 'Bob', friendEmail: 'bob@example.com' }, a.token);
  assert.strictEqual(inv.status, 200);
  assert.strictEqual(inv.json.emailSent, false); // no EmailJS keys in tests
  const token = new URL(inv.json.link).searchParams.get('token');
  assert.strictEqual((await call('GET', '/api/invites/' + token)).json.docTitle, 'Untitled presentation');
  const acc = await call('POST', `/api/invites/${token}/accept`, null, b.token);
  assert.strictEqual(acc.json.id, id);
  assert.strictEqual((await call('POST', `/api/invites/${token}/accept`, null, b.token)).status, 404);
  const slide = json.doc.content.slides[0];
  const patch = { slides: { [slide.id]: { ...slide, bg: '#112233' }, newone: { elements: [{ type: 'text', text: 'x' }] } }, order: ['newone', slide.id] };
  const put = await call('PUT', '/api/docs/' + id, { patch }, b.token);
  assert.deepStrictEqual(put.json.doc.content.slides.map((s) => s.id), ['newone', slide.id]);
  assert.strictEqual(put.json.doc.content.slides[1].bg, '#112233');
  assert.strictEqual((await call('DELETE', '/api/docs/' + id, null, b.token)).status, 403);
  assert.strictEqual((await call('DELETE', '/api/docs/' + id, null, a.token)).status, 200);
});
