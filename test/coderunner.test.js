'use strict';
// Runs the real browser worker script (public/coderunner.js) in a Node vm
// sandbox with a fake postMessage, so the execution engine is tested as-is.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'public', 'coderunner.js'), 'utf8');

function run(code, opts = {}) {
  return new Promise((resolve, reject) => {
    const lines = [];
    const sandbox = { console: {} };
    sandbox.self = sandbox;
    sandbox.postMessage = (m) => {
      if (m.kind === 'done') resolve(lines);
      else lines.push(m);
    };
    vm.createContext(sandbox);
    vm.runInContext(SRC, sandbox, { filename: 'coderunner.js' });
    Promise.resolve(sandbox.onmessage({ data: { code, checkOnly: !!opts.checkOnly } })).catch(reject);
  });
}

// postMessage payloads come from a vm sandbox (different realm), so compare structurally
const eq = (a, b) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b));

test('runner captures console output, warnings and objects', async () => {
  const lines = await run("console.log('hi', { a: 1 }); console.warn('careful');");
  eq(lines, [
    { kind: 'line', level: 'log', text: 'hi {\n  "a": 1\n}' },
    { kind: 'line', level: 'warn', text: 'careful' },
  ]);
});

test('runner supports top-level await and reports a returned value', async () => {
  const lines = await run('return await Promise.resolve(6 * 7);');
  eq(lines, [{ kind: 'line', level: 'result', text: '42' }]);
});

test('runner surfaces runtime errors with the real line number', async () => {
  const lines = await run('const a = 1;\nnull.f;');
  assert.strictEqual(lines.length, 1);
  assert.strictEqual(lines[0].level, 'error');
  assert.match(lines[0].text, /TypeError/);
  assert.match(lines[0].text, /\(line 2\)/);
});

test('find-error checks syntax without executing the code', async () => {
  const ok = await run("throw new Error('boom');", { checkOnly: true });
  eq(ok.map((l) => l.kind), ['syntax-ok']);
  const bad = await run('const = ;', { checkOnly: true });
  assert.strictEqual(bad.length, 1);
  assert.strictEqual(bad[0].kind, 'syntax');
  assert.ok(bad[0].text.length > 0);
});

test('running broken code reports the syntax error instead of executing', async () => {
  const lines = await run("console.log('never');\nconst = ;");
  assert.strictEqual(lines.length, 1);
  assert.strictEqual(lines[0].kind, 'syntax');
});
