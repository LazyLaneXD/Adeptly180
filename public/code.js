(async function () {
  const id = new URLSearchParams(location.search).get('id');
  const user = await A.ensureUser();
  if (!user) return;
  document.getElementById('top').replaceWith(A.topbar(user));
  const bar = document.getElementById('bar'), tools = document.getElementById('tools');
  const ta = document.getElementById('code'), gutter = document.getElementById('gutter');
  const out = document.getElementById('codeOut'), outBody = document.getElementById('outBody');

  let doc;
  try { doc = (await A.api('GET', '/docs/' + encodeURIComponent(id))).doc; } catch (e) { ta.disabled = true; ta.value = e.message; return; }
  if (doc.type === 'opdf') { location.href = '/deck?id=' + id; return; }
  if (doc.type === 'otdf') { location.href = '/editor?id=' + id; return; }
  document.title = doc.title + ' - Adeptly 180';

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
    const blob = new Blob([ta.value], { type: 'text/javascript' });
    const a = A.el('a', { href: URL.createObjectURL(blob), download: (title.value || 'code') + '.js' });
    a.click(); URL.revokeObjectURL(a.href);
  } });
  bar.append(title, badge, status, typingEl, A.el('span', { style: 'flex:1' }), people, dl,
    A.el('button', { class: 'btn small', text: 'Invite', onclick: () => A.shareDialog(id) }));

  /* ---- editor: line numbers, Tab / Enter indent, Ctrl+Enter to run ---- */
  ta.value = doc.content.code || '';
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
    const code = ta.value;
    const body = { code };
    if (titleDirty) body.title = title.value;
    try {
      const r = await A.api('PUT', '/docs/' + id, body);
      rev = r.doc.rev;
      curDoc = r.doc;
      renderPeople();
      if (ta.value === code) dirty = false;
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
  document.getElementById('coClear').addEventListener('click', () => { outBody.textContent = ''; });
  const coFull = document.getElementById('coFull');
  coFull.addEventListener('click', () => {
    const full = out.classList.toggle('full');
    coFull.textContent = full ? '✕ Exit' : '⛶ Fullscreen';
  });
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && out.classList.contains('full')) { out.classList.remove('full'); coFull.textContent = '⛶ Fullscreen'; }
  });

  /* ---- running code: Web Worker (isolated, 8 s timeout) with in-page fallback ---- */
  let worker = null, runTimer = null, workerBroken = false;
  function stopWorker() {
    if (worker) { try { worker.terminate(); } catch { /* ignore */ } worker = null; }
    if (runTimer) { clearTimeout(runTimer); runTimer = null; }
  }
  const fmtInline = (v) => {
    if (typeof v === 'string') return v;
    if (v instanceof Error) return v.stack || String(v);
    if (v === undefined) return 'undefined';
    try { const s = JSON.stringify(v, (k, x) => (typeof x === 'bigint' ? String(x) + 'n' : x), 2); return s === undefined ? String(v) : s; }
    catch { return String(v); }
  };
  async function executeInPage(code, checkOnly) {
    const send = (level, args) => addLine(level, args.map(fmtInline).join(' '));
    const orig = {};
    for (const k of ['log', 'info', 'debug', 'warn', 'error']) orig[k] = console[k];
    console.log = console.info = console.debug = (...a) => send('log', a);
    console.warn = (...a) => send('warn', a);
    console.error = (...a) => send('error', a);
    try {
      let fn;
      try { fn = new Function('return (async function () {\n' + code + '\n})();'); }
      catch (e) { addLine('error', 'SyntaxError: ' + (e.message || e)); return; }
      if (checkOnly) { addLine('result', '✓ No syntax errors found'); return; }
      const r = await fn();
      if (r !== undefined) send('result', [r]);
    } catch (e) {
      addLine('error', e && e.message ? (e.name || 'Error') + ': ' + e.message : String(e));
    } finally {
      for (const k of Object.keys(orig)) console[k] = orig[k];
    }
  }
  function execute(checkOnly) {
    const code = ta.value;
    addLine('meta', checkOnly ? '🔍 Checking for errors…' : '▶ Run ' + new Date().toLocaleTimeString());
    if (workerBroken) { executeInPage(code, checkOnly); return; }
    stopWorker();
    let gotMsg = false;
    try { worker = new Worker('/coderunner.js'); }
    catch { workerBroken = true; executeInPage(code, checkOnly); return; }
    const started = Date.now();
    worker.onmessage = (ev) => {
      gotMsg = true;
      const m = ev.data || {};
      if (m.kind === 'line') addLine(m.level, m.text);
      else if (m.kind === 'syntax') addLine('error', 'SyntaxError: ' + m.text + (m.line ? ' (line ' + m.line + ')' : ''));
      else if (m.kind === 'syntax-ok') addLine('result', '✓ No syntax errors found');
      else if (m.kind === 'done') {
        if (!checkOnly) addLine('meta', '✓ Done in ' + (Date.now() - started) + ' ms');
        stopWorker();
      }
    };
    worker.onerror = (e) => {
      if (!gotMsg) {
        stopWorker();
        workerBroken = true;
        executeInPage(code, checkOnly);
      } else addLine('error', 'Worker error: ' + (e.message || 'unknown'));
    };
    runTimer = setTimeout(() => {
      addLine('error', '⏱ Timed out after 8 s — possible infinite loop.');
      stopWorker();
    }, 8000);
    try { worker.postMessage({ code, checkOnly }); }
    catch { stopWorker(); workerBroken = true; executeInPage(code, checkOnly); }
  }

  /* ---- toolbar ---- */
  tools.append(
    A.el('button', { class: 'primary', text: '▶ Run', title: 'Run the code (Ctrl+Enter)', onclick: () => execute(false) }),
    A.el('button', { text: '🔍 Find error', title: 'Check for syntax errors without running', onclick: () => execute(true) }),
    A.el('span', { class: 'sep' }),
    A.el('span', { class: 'status', text: 'JavaScript · Ctrl+Enter to run · output is on the right' }));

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
      if (document.activeElement !== title) title.value = d.title;
      if (document.activeElement !== ta) {
        ta.value = d.content.code || '';
        drawGutter();
      }
      status.textContent = 'Updated live';
    } catch { /* retry next tick */ }
  };
  setInterval(sync, 2000);
  setTimeout(sync, 400);

  addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
})();
