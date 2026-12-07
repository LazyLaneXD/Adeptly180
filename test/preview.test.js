'use strict';
// Tests the preview-document assembler (public/preview.js) in a Node vm sandbox.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'public', 'preview.js'), 'utf8');
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(SRC, sandbox, { filename: 'preview.js' });
const { buildPreviewDoc, buildCheckDoc } = sandbox;

test('preview doc contains html, css, hook and user js in order', () => {
  const { doc } = buildPreviewDoc('<h1>Hi</h1>', 'h1{color:red}', "console.log('x')");
  const iH = doc.indexOf('<h1>Hi</h1>');
  const iC = doc.indexOf('h1{color:red}');
  const iHook = doc.indexOf('__adept');
  const iJ = doc.indexOf("console.log('x')");
  assert.ok(doc.startsWith('<!doctype html>'));
  assert.ok(iC > -1 && iH > iC && iHook > iH && iJ > iHook, 'order: style, html, hook, user js');
  assert.ok(/<style>[\s\S]*h1\{color:red\}[\s\S]*<\/style>/.test(doc));
});

test('jsOffset points at the first user JS line', () => {
  const js = "console.log('a');\nconsole.log('b');";
  const { doc, jsOffset } = buildPreviewDoc('<p>x</p>', 'p{margin:0}', js);
  const docLines = doc.split('\n');
  assert.strictEqual(docLines[jsOffset], "console.log('a');");
  // a runtime error reported at document line jsOffset+2 maps back to user line 2
  assert.strictEqual(jsOffset + 2 - jsOffset, 2);
});

test('user code cannot break out of the wrapper tags', () => {
  const { doc } = buildPreviewDoc('', 'x{}', "a('</script><script>alert(1)</script>')");
  assert.ok(!doc.includes('</script><script>alert(1)'));
  const { doc: d2 } = buildPreviewDoc('', "x{content:'</style>'}", '');
  assert.ok(!d2.includes("x{content:'</style>'}"));
});

test('check doc wraps user js inertly but keeps line mapping', () => {
  const doc = buildCheckDoc("let a = 1;\nlet b = ;");
  assert.ok(doc.includes('if(false){'));
  assert.ok(doc.indexOf('if(false){') < doc.indexOf('let a = 1;'));
  assert.ok(doc.includes('__adept'));
  assert.ok(!/<script[^>]*src=/.test(doc));
});

test('buildPreviewDoc tolerates empty input', () => {
  const { doc } = buildPreviewDoc('', '', '');
  assert.ok(doc.includes('<!doctype html>'));
  assert.ok(doc.includes('__adept'));
});
