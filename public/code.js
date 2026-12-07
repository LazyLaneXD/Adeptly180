(async function () {
  const id = new URLSearchParams(location.search).get('id');
  const user = await A.ensureUser();
  if (!user) return;
  document.getElementById('top').replaceWith(A.topbar(user));
  const bar = document.getElementById('bar'), tools = document.getElementById('tools');
  const ctabs = document.getElementById('ctabs');
  const ta = document.getElementById('code'), gutter = document.getElementById('gutter');
  const out = document.getElementById('codeOut'), outBody = document.getElementById('outBody');
  const preview = document.getElementById('preview');

  let doc;
  try { doc = (await A.api('GET', '/docs/' + encodeURIComponent(id))).doc; } catch (e) { ta.disabled = true; ta.value = e.message; return; }
  if (doc.type === 'opdf') { location.href = '/deck?id=' + id; return; }
  if (doc.type === 'otdf') { location.href = '/editor?id=' + id; return; }
  document.title = doc.title + ' - Adeptly 180';

  /* ---- three buffers: HTML, CSS, JS (stored together as one HTML document) ---- */
  const STARTERS = {
    html: [
      '<h1 id="title">Hello from AdeptCode</h1>',
      '<p>Edit the HTML, CSS and JS tabs, then press Run.</p>',
      '<button id="btn">Click me</button>',
      '',
    ].join('\n'),
    css: [
      'body { font-family: system-ui, sans-serif; margin: 24px; }',
      'h1 { color: #1a73e8; }',
      'button { padding: 8px 16px; border-radius: 8px; border: 1px solid #111; background: #fff; cursor: pointer; }',
      '',
    ].join('\n'),
    js: [
      "document.getElementById('btn').addEventListener('click', () => {",
      "  document.getElementById('title').textContent = 'It works!';",
      "  console.log('Button clicked');",
      '});',
      "console.log('Preview ready');",
      '',
    ].join('\n'),
  };
  const TAG_RE = {
    css: /<style[^>]*>([\s\S]*?)<\/style>/i,
    js: /<script[^>]*>([\s\S]*?)<\/script>/i,
  };
  function parseContent() {
    const c = doc.content;
    if (c && typeof c === 'object' && !Array.isArray(c) && ['html', 'css', 'js'].some((k) => typeof c[k] === 'string')) {
      return { html: c.html || '', css: c.css || '', js: c.js || '' };
    }
    const all = (c && typeof c.code === 'string') ? c.code : '';
    if (!all.trim()) return { ...STARTERS };
    const css = TAG_RE.css.exec(all);
    const js = TAG_RE.js.exec(all);
    const html = all.replace(TAG_RE.css, '').replace(TAG_RE.js, '').trim();
    return { html, css: css ? css[1].replace(/^\n|\n$/g, '') : '', js: js ? js[1].replace(/^\n|\n$/g, '') : '' };
  }
  function buildCombined() {
    return buffers.html
      + '\n\n<style>\n' + buffers.css + '\n</style>'
      + '\n\n<script>\n' + buffers.js + '\n</' + 'script>\n';
  }
  const buffers = parseContent();
  let activeTab = 'html';

  let rev = doc.rev, dirty = false, saving = false, titleDirty = false, lastTypeAt = 0;
  const markTyping = () => { lastTypeAt = Date.now(); };

  /* ---- header ---- */
  const title = A.el('input', { class: 'title-in', value: doc.title, maxlength: '200', 'aria-label': 'Title' });
  const badge = A.el('span', { class: 'badge', text: 'Code' });
  const status = A.el('span', { class: 'status', text: 'Saved' });
  const typingEl = A.el('span', { class: 'typing-label' });
  const people = A.el('div', { class: 'people' });
  let curDoc = doc, lastPeople = [];
  function renderPeople() {
    typingEl.textContent = A.renderPeople(people, curDoc, lastPeople, user.id);
  }
  renderPeople();
  const dl = A.el('button', { class: 'btn small ghost', text: 'Download', onclick: () => {
    syncBuffer();
    const blob = new Blob([buildCombined()], { type: 'text/html' });
    const a = A.el('a', { href: URL.createObjectURL(blob), download: (title.value || 'page') + '.html' });
    a.click(); URL.revokeObjectURL(a.href);
  } });
  bar.append(title, badge, status, typingEl, A.el('span', { style: 'flex:1' }), people, dl,
    A.el('button', { class: 'btn small ghost', text: '🔗 Public view', onclick: () => A.publicLinkDialog(id, doc.isOwner, curDoc.public) }),
    A.el('button', { class: 'btn small', text: 'Invite', onclick: () => A.shareDialog(id) }),
    delBtn());
  function delBtn() {
    const b = A.el('button', { class: 'btn small ghost danger', text: 'Delete' });
    if (!doc.isOwner) { b.disabled = true; b.title = 'Only the owner can delete this'; b.style.opacity = '.45'; b.style.cursor = 'not-allowed'; return b; }
    b.onclick = async () => {
      if (!confirm(`Delete "${title.value}" for everyone? This cannot be undone.`)) return;
      try { await A.api('DELETE', '/docs/' + id); location.href = '/adeptcode'; } catch (e) { alert(e.message); }
    };
    return b;
  }

  /* ---- tabs ---- */
  const tabBtns = {};
  for (const [key, label] of [['html', 'HTML'], ['css', 'CSS'], ['js', 'JS']]) {
    const b = A.el('button', { text: label, onclick: () => switchTab(key) });
    tabBtns[key] = b;
    ctabs.append(b);
  }
  function switchTab(key) {
    if (key === activeTab) return;
    buffers[activeTab] = ta.value;
    activeTab = key;
    ta.value = buffers[key];
    for (const k of Object.keys(tabBtns)) tabBtns[k].classList.toggle('sel', k === key);
    drawGutter();
    ta.focus();
  }
  function syncBuffer() { buffers[activeTab] = ta.value; }

  /* ---- editor: line numbers, Tab / Enter indent, Ctrl+Enter to run ---- */
  ta.value = buffers.html;
  let gutterLines = 0;
  function drawGutter() {
    const n = ta.value.split('\n').length;
    if (n === gutterLines) return;
    gutterLines = n;
    let s = '';
    for (let i = 1; i <= n; i++) s += (i > 1 ? '\n' : '') + i;
    gutter.textContent = s;
  }
  drawGutter();
  ta.addEventListener('scroll', () => { gutter.scrollTop = ta.scrollTop; });
  const changed = () => { dirty = true; markTyping(); drawGutter(); status.textContent = 'Editing…'; queueSave(); };
  ta.addEventListener('input', changed);
  ta.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); execute(false); return; }
    const s = ta.selectionStart, en = ta.selectionEnd;
    if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) {
        const ls = ta.value.lastIndexOf('\n', s - 1) + 1;
        if (ta.value.slice(ls, ls + 2) === '  ') ta.setRangeText('', ls, ls + 2, 'preserve');
      } else ta.setRangeText('  ', s, en, 'end');
      changed();
    } else if (e.key === 'Enter' && !e.shiftKey) {
      const ls = ta.value.lastIndexOf('\n', s - 1) + 1;
      const ind = /^[ \t]*/.exec(ta.value.slice(ls, s))[0];
      if (ind) { e.preventDefault(); ta.setRangeText('\n' + ind, s, en, 'end'); changed(); }
    }
  });

  /* ---- saving ---- */
  async function save() {
    if (saving) return;
    saving = true; status.textContent = 'Saving…';
    syncBuffer();
    const combined = buildCombined();
    const body = { code: combined };
    if (titleDirty) body.title = title.value;
    try {
      const r = await A.api('PUT', '/docs/' + id, body);
      rev = r.doc.rev;
      curDoc = r.doc;
      renderPeople();
      if (buildCombined() === combined) dirty = false;
      titleDirty = false;
      status.textContent = 'Saved';
    } catch (e) { status.textContent = 'Save failed: ' + e.message; }
    saving = false;
    if (dirty) queueSave();
  }
  const queueSave = A.debounce(save, 500);
  title.addEventListener('input', () => { titleDirty = true; dirty = true; markTyping(); document.title = title.value + ' - Adeptly 180'; queueSave(); });

  /* ---- code output pane ---- */
  function addLine(level, text) {
    const ph = outBody.querySelector('.ln.ph');
    if (ph) ph.remove();
    outBody.append(A.el('div', { class: 'ln ' + level, text: String(text) }));
    outBody.scrollTop = outBody.scrollHeight;
  }
  document.getElementById('coClear').addEventListener('click', () => {
    outBody.textContent = '';
    preview.removeAttribute('srcdoc');
    out.classList.remove('showview');
  });
  const coFull = document.getElementById('coFull');
  coFull.addEventListener('click', () => {
    const full = out.classList.toggle('full');
    coFull.textContent = full ? '✕ Exit' : '⛶ Fullscreen';
  });
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && out.classList.contains('full')) { out.classList.remove('full'); coFull.textContent = '⛶ Fullscreen'; }
  });

  /* ---- preview iframe: console + errors stream back via postMessage ---- */
  let gotMsg = false;
  addEventListener('message', (e) => {
    if (e.source !== preview.contentWindow) return;
    const m = e.data || {};
    if (!m.__adept) return;
    gotMsg = true;
    if (m.kind === 'line') addLine(m.level, m.text);
    else if (m.kind === 'done') addLine('meta', '✓ Rendered');
  });

  /* ---- running code ---- */
  // Strict Content-Security-Policy deployments (no 'unsafe-inline'/'unsafe-eval')
  // block running user code in the browser; detect that once and say so honestly.
  let codeRunsAllowed = null;
  function codeAllowed() {
    if (codeRunsAllowed === null) {
      try { new Function('return 1'); codeRunsAllowed = true; } catch { codeRunsAllowed = false; }
    }
    return codeRunsAllowed;
  }
  function cspNote() {
    addLine('error', 'Running code is blocked by this deployment\'s Content-Security-Policy.');
    addLine('meta', 'It works in local development: npm run dev → http://localhost:3000');
  }

  function execute(checkOnly) {
    if (!codeAllowed()) { cspNote(); return; }
    syncBuffer();
    if (checkOnly) {
      addLine('meta', '🔍 Checking the JS tab for errors…');
      if (!buffers.js.trim()) { addLine('result', '✓ No syntax errors found'); return; }
      try { new Function(buffers.js); addLine('result', '✓ No syntax errors found'); }
      catch (e) { addLine('error', 'SyntaxError: ' + (e.message || e)); }
      return;
    }
    addLine('meta', '▶ Run ' + new Date().toLocaleTimeString());
    gotMsg = false;
    preview.srcdoc = window.buildPreviewDoc(buffers.html, buffers.css, buffers.js).doc;
    out.classList.add('showview');
    clearTimeout(execute.timer);
    execute.timer = setTimeout(() => {
      if (!gotMsg) addLine('meta', 'No console output — your page may still have rendered.');
    }, 2500);
  }

  /* ---- toolbar ---- */
  tools.append(
    A.el('button', { class: 'primary', text: '▶ Run', title: 'Render the page (Ctrl+Enter)', onclick: () => execute(false) }),
    A.el('button', { text: '🔍 Find error', title: 'Syntax-check the JS tab without running', onclick: () => execute(true) }),
    A.el('span', { class: 'sep' }),
    A.el('span', { class: 'status', text: 'HTML + CSS + JS · Ctrl+Enter to run · output is on the right' }));

  /* ---- live updates + presence (who's online / typing) ---- */
  const sync = async () => {
    if (saving || document.hidden) return;
    try {
      const r = await A.api('POST', `/docs/${id}/sync`, { typing: Date.now() - lastTypeAt < 4000, rev });
      if (!r.unchanged && r.doc) curDoc = r.doc;
      lastPeople = r.people || [];
      renderPeople();
      if (r.unchanged || dirty) return;
      const d = r.doc;
      rev = d.rev;
      doc = d;
      Object.assign(buffers, parseContent());
      if (document.activeElement !== title) title.value = d.title;
      if (document.activeElement !== ta) {
        ta.value = buffers[activeTab];
        drawGutter();
      }
      status.textContent = 'Updated live';
    } catch { /* retry next tick */ }
  };
  setInterval(sync, 2000);
  setTimeout(sync, 400);

  addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
})();

