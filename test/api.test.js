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
const signup = async (name, email) => {
  let r = await call('POST', '/api/auth/signup', { name, email, password: 'secret123' });
  if (r.status === 409) r = await call('POST', '/api/auth/login', { email, password: 'secret123' });
  return r.json;
};

test('requires auth and validates accounts', async () => {
  assert.strictEqual((await call('GET', '/api/docs')).status, 401);
  assert.strictEqual((await call('POST', '/api/auth/signup', { name: 'A', email: 'bad', password: 'secret123' })).status, 400);
  assert.strictEqual((await call('POST', '/api/auth/signup', { name: 'A', email: 'a@b.co', password: 'short' })).status, 400);
  assert.strictEqual((await call('POST', '/api/auth/signup', { name: '', email: 'a@b.co', password: 'secret123' })).status, 400);
  assert.strictEqual((await call('POST', '/api/auth/login', { email: 'ghost@b.co', password: 'secret123' })).status, 401);
});

test('accounts remember users and their documents across logins', async () => {
  const email = 'carol@example.com';
  const s1 = (await call('POST', '/api/auth/signup', { name: 'Carol', email, password: 'pw123456' })).json;
  assert.ok(s1.token);
  assert.strictEqual((await call('POST', '/api/auth/signup', { name: 'Carol Again', email, password: 'pw123456' })).status, 409);
  await call('POST', '/api/docs', { type: 'otdf', title: 'Keep me' }, s1.token);
  // Fresh login (new token) must return the same account and its documents
  const s2 = (await call('POST', '/api/auth/login', { email, password: 'pw123456' })).json;
  assert.strictEqual(s2.user.id, s1.user.id);
  assert.strictEqual(s2.user.name, 'Carol');
  assert.deepStrictEqual((await call('GET', '/api/docs?type=otdf', null, s2.token)).json.docs.map((d) => d.title), ['Keep me']);
  assert.strictEqual((await call('POST', '/api/auth/login', { email, password: 'wrong-pass' })).status, 401);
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

test('sync endpoint reports presence and doc changes', async () => {
  const a = await signup('Ann', 'ann@example.com');
  const b = await signup('Bob', 'bob@example.com');
  const { json } = await call('POST', '/api/docs', { type: 'otdf' }, a.token);
  const id = json.doc.id;

  // Bob is not a member yet -> cannot sync
  assert.strictEqual((await call('POST', `/api/docs/${id}/sync`, { rev: 1, typing: false }, b.token)).status, 404);

  // Ann syncs as typing at the current rev -> unchanged, presence lists her typing
  let r = await call('POST', `/api/docs/${id}/sync`, { rev: json.doc.rev, typing: true }, a.token);
  assert.strictEqual(r.json.unchanged, true);
  assert.deepStrictEqual(r.json.people.map((p) => [p.name, p.typing]), [['Ann', true]]);

  // Ann stops typing -> flag clears on the next heartbeat
  r = await call('POST', `/api/docs/${id}/sync`, { rev: json.doc.rev, typing: false }, a.token);
  assert.deepStrictEqual(r.json.people.map((p) => [p.name, p.typing]), [['Ann', false]]);

  // Ann edits the doc; Bob (once a member) sees the new rev + doc via sync
  const inv = await call('POST', `/api/docs/${id}/invite`, { friendName: 'Bob', friendEmail: 'bob@example.com' }, a.token);
  const token = new URL(inv.json.link).searchParams.get('token');
  await call('POST', `/api/invites/${token}/accept`, null, b.token);
  await call('PUT', '/api/docs/' + id, { html: '<p>new</p>' }, a.token);
  r = await call('POST', `/api/docs/${id}/sync`, { rev: 1, typing: true }, b.token);
  assert.strictEqual(r.json.unchanged, undefined);
  assert.strictEqual(r.json.doc.rev, 2);
  assert.strictEqual(r.json.doc.content.html, '<p>new</p>');
  const names = r.json.people.map((p) => p.name).sort();
  assert.deepStrictEqual(names, ['Ann', 'Bob']);
});

test('code documents: create, edit, list filter, size cap', async () => {
  const a = await signup('Cody', 'cody@example.com');
  const { json } = await call('POST', '/api/docs', { type: 'code' }, a.token);
  assert.strictEqual(json.doc.type, 'code');
  assert.strictEqual(json.doc.title, 'Untitled code');
  assert.match(json.doc.content.code, /AdeptCode/);
  const put = await call('PUT', '/api/docs/' + json.doc.id, { code: 'console.log(1);' }, a.token);
  assert.strictEqual(put.json.doc.content.code, 'console.log(1);');
  assert.strictEqual((await call('GET', '/api/docs?type=code', null, a.token)).json.docs.length, 1);
  assert.strictEqual((await call('GET', '/api/docs?type=otdf', null, a.token)).json.docs.length, 0);
  assert.strictEqual((await call('PUT', '/api/docs/' + json.doc.id, { code: 'x'.repeat(600 * 1024) }, a.token)).status, 413);
});

test('delete removes the doc for everyone; only the owner may delete', async () => {
  const a = await signup('Dana', 'dana@example.com');
  const b = await signup('Eli', 'eli@example.com');
  const { json } = await call('POST', '/api/docs', { type: 'otdf', title: 'Doomed' }, a.token);
  const id = json.doc.id;
  const inv = await call('POST', `/api/docs/${id}/invite`, { friendName: 'Eli', friendEmail: 'eli@example.com' }, a.token);
  const token = new URL(inv.json.link).searchParams.get('token');
  await call('POST', `/api/invites/${token}/accept`, null, b.token);
  assert.strictEqual((await call('GET', '/api/docs?type=otdf', null, b.token)).json.docs.length, 1);
  assert.strictEqual((await call('DELETE', '/api/docs/' + id, null, b.token)).status, 403);
  assert.strictEqual((await call('DELETE', '/api/docs/' + id, null, a.token)).status, 200);
  assert.strictEqual((await call('GET', '/api/docs/' + id, null, a.token)).status, 404);
  assert.strictEqual((await call('GET', '/api/docs?type=otdf', null, b.token)).json.docs.length, 0);
});

test('Classora IDs create rooms, join codes, personal OCDF copies, turn-ins and grades', async () => {
  const classoraSignup = (name, email, role) => call('POST', '/api/classora/auth/signup', { name, email, password: 'classora-pass-123', role });
  const teacher = await classoraSignup('Teacher T', 'teacher@school.test', 'teacher');
  const student = await classoraSignup('Student S', 'student@school.test', 'student');
  const otherStudent = await classoraSignup('Student O', 'other@school.test', 'student');
  assert.strictEqual(teacher.status, 200);
  assert.strictEqual(student.status, 200);
  assert.strictEqual((await call('POST', '/api/classora/classes', { name: 'Science 7' }, student.json.token)).status, 403);
  const classroom = await call('POST', '/api/classora/classes', { name: 'Science 7' }, teacher.json.token);
  assert.strictEqual(classroom.status, 200);
  assert.ok(classroom.json.class.code);
  assert.strictEqual((await call('POST', '/api/classora/join', { code: classroom.json.class.code }, student.json.token)).status, 200);

  const adeptTeacher = await signup('Teacher T', 'teacher@school.test');
  const source = await call('POST', '/api/docs', { type: 'otdf', title: 'Lab notes' }, adeptTeacher.token);
  await call('PUT', '/api/docs/' + source.json.doc.id, { html: '<h2>Observe</h2><p>Record your result.</p>' }, adeptTeacher.token);
  const assigned = await fetch(base + `/api/classora/classes/${classroom.json.class.id}/assignments`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + teacher.json.token, 'X-Adeptly-Authorization': 'Bearer ' + adeptTeacher.token },
    body: JSON.stringify({ docId: source.json.doc.id }),
  });
  assert.strictEqual(assigned.status, 200);
  const assignment = (await assigned.json()).assignment;
  assert.strictEqual((await call('GET', '/api/classora/assignments/' + assignment.id, null, otherStudent.json.token)).status, 404);
  const personal = await call('GET', '/api/classora/assignments/' + assignment.id, null, student.json.token);
  assert.strictEqual(personal.json.work.content.html, '<h2>Observe</h2><p>Record your result.</p>');
  assert.strictEqual((await call('PUT', `/api/classora/assignments/${assignment.id}/work`, { html: '<p>My result</p>', submit: true }, otherStudent.json.token)).status, 404);
  assert.strictEqual((await call('PUT', `/api/classora/assignments/${assignment.id}/work`, { html: '<p>My result</p>', submit: true }, student.json.token)).status, 200);
  assert.strictEqual((await call('PUT', `/api/classora/assignments/${assignment.id}/work`, { html: '<p>Change after turn-in</p>' }, student.json.token)).status, 409);
  const teacherView = await call('GET', '/api/classora/classes/' + classroom.json.class.id, null, teacher.json.token);
  const submission = teacherView.json.class.assignments[0].submissions[0];
  assert.strictEqual(submission.content.html, '<p>My result</p>');
  assert.strictEqual(Object.hasOwn(teacherView.json.class.students[0], 'email'), false);
  const gradeResult = await call('POST', `/api/classora/classes/${classroom.json.class.id}/assignments/${assignment.id}/grade`, { studentId: student.json.user.id, score: 94, feedback: 'Clear observation' }, teacher.json.token);
  assert.strictEqual(gradeResult.status, 200, JSON.stringify(gradeResult.json));
  const graded = await call('GET', '/api/classora/assignments/' + assignment.id, null, student.json.token);
  assert.strictEqual(graded.json.work.score, 94);
  assert.strictEqual(graded.json.work.feedback, 'Clear observation');
});

test('public view: owner shares, anyone can read, no auth needed', async () => {
  const a = await signup('Fay', 'fay@example.com');
  const b = await signup('Gus', 'gus@example.com');
  const { json } = await call('POST', '/api/docs', { type: 'opdf', title: 'Slides!' }, a.token);
  const id = json.doc.id;

  // not public yet
  assert.strictEqual((await call('GET', '/api/public/' + id)).status, 404);

  // Gus is not the owner -> cannot publish
  const inv = await call('POST', `/api/docs/${id}/invite`, { friendName: 'Gus', friendEmail: 'gus@example.com' }, a.token);
  const token = new URL(inv.json.link).searchParams.get('token');
  await call('POST', `/api/invites/${token}/accept`, null, b.token);
  assert.strictEqual((await call('PUT', '/api/docs/' + id, { public: true }, b.token)).status, 403);
  assert.strictEqual((await call('GET', '/api/public/' + id)).status, 404);

  // owner publishes -> unauthenticated read-only fetch works
  assert.strictEqual((await call('PUT', '/api/docs/' + id, { public: true }, a.token)).status, 200);
  const pub = await call('GET', '/api/public/' + id);
  assert.strictEqual(pub.status, 200);
  assert.strictEqual(pub.json.title, 'Slides!');
  assert.strictEqual(pub.json.type, 'opdf');
  assert.ok(Array.isArray(pub.json.content.slides));
  assert.strictEqual(pub.json.rev, undefined); // read-only payload, no internals
});
