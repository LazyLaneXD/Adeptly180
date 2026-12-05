(async function () {
  const id = new URLSearchParams(location.search).get('id');
  const user = await A.ensureUser();
  if (!user) return;
  document.getElementById('top').replaceWith(A.topbar(user));
  const page = document.getElementById('page');
  const bar = document.getElementById('bar');
  const tools = document.getElementById('tools');

  let doc;
  try { doc = (await A.api('GET', '/docs/' + encodeURIComponent(id))).doc; } catch (e) { page.contentEditable = 'false'; page.textContent = e.message; return; }
  if (doc.type !== 'otdf') { location.href = '/deck?id=' + id; return; }
  document.title = doc.title + ' - Adeptly 180';

  let rev = doc.rev, dirty = false, saving = false, titleDirty = false;
  const title = A.el('input', { class: 'title-in', value: doc.title, maxlength: '200', 'aria-label': 'Title' });
  const status = A.el('span', { class: 'status', text: 'Saved' });
  const people = A.el('div', { class: 'people' });
  const share = A.el('button', { class: 'btn small', text: 'Invite', onclick: () => A.shareDialog(id) });
  const dl = A.el('button', { class: 'btn small ghost', text: 'Download', onclick: () => {
    const blob = new Blob([`<!doctype html><meta charset="utf-8"><title>${title.value.replace(/[<&]/g, '')}</title>` + page.innerHTML], { type: 'text/html' });
    const a = A.el('a', { href: URL.createObjectURL(blob), download: (title.value || 'document') + '.html' });
    a.click(); URL.revokeObjectURL(a.href);
  } });
  const print = A.el('button', { class: 'btn small ghost', text: 'Print', onclick: () => window.print() });
  bar.append(title, status, A.el('span', { class: 'status', style: 'flex:1' }), people, dl, print, share);

  function renderPeople(d) {
    people.textContent = '';
    [{ name: d.owner }, ...d.collaborators].forEach((p) => people.append(A.el('span', { class: 'chip', title: p.name, text: A.initials(p.name) })));
  }
  renderPeople(doc);
  page.innerHTML = A.sanitizeHtml(doc.content.html);

  /* ---- toolbar ---- */
  let saved = null;
  document.addEventListener('selectionchange', () => {
    const s = getSelection();
    if (s.rangeCount && page.contains(s.anchorNode)) saved = s.getRangeAt(0).cloneRange();
  });
  function run(fn) {
    page.focus();
    if (saved) { const s = getSelection(); s.removeAllRanges(); s.addRange(saved); }
    document.execCommand('styleWithCSS', false, true);
    fn();
  }
  const cmd = (c, v) => run(() => document.execCommand(c, false, v));
  const btn = (label, c, v, tip) => A.el('button', { text: label, title: tip || c, onmousedown: (e) => e.preventDefault(), onclick: () => cmd(c, v) });
  const sep = () => A.el('span', { class: 'sep' });
  const select = (opts, onchange, tip, width) => {
    const s = A.el('select', { title: tip, style: width ? `width:${width}px` : '' });
    opts.forEach(([v, l]) => s.append(A.el('option', { value: v, text: l })));
    s.addEventListener('change', () => { onchange(s.value); s.selectedIndex = 0; });
    return s;
  };
  const FONTS = ['Arial', 'Times New Roman', 'Georgia', 'Courier New', 'Verdana', 'Trebuchet MS', 'Roboto', 'Open Sans', 'Lato', 'Montserrat', 'Merriweather', 'Playfair Display', 'Lora', 'Oswald', 'Pacifico', 'Source Code Pro'];
  const fontSel = select([['', 'Font'], ...FONTS.map((f) => [f, f])], (v) => v && cmd('fontName', v), 'Font', 130);
  const sizeSel = select([['', 'Size'], ...[8, 10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72].map((n) => [n, n])], (v) => v && run(() => {
    document.execCommand('fontSize', false, '7');
    page.querySelectorAll('font[size="7"]').forEach((f) => { const s = A.el('span'); s.style.fontSize = v + 'px'; while (f.firstChild) s.append(f.firstChild); f.replaceWith(s); });
    page.querySelectorAll('span').forEach((s) => { if (s.style.fontSize === 'xxx-large') s.style.fontSize = v + 'px'; });
    page.dispatchEvent(new Event('input', { bubbles: true }));
  }), 'Size', 70);
  const styleSel = select([['', 'Style'], ['p', 'Normal'], ['h1', 'Heading 1'], ['h2', 'Heading 2'], ['h3', 'Heading 3'], ['blockquote', 'Quote'], ['pre', 'Code block']], (v) => v && cmd('formatBlock', v), 'Paragraph style', 110);
  const fg = A.el('input', { type: 'color', value: '#000000', title: 'Text color', oninput: (e) => cmd('foreColor', e.target.value) });
  const hl = A.el('input', { type: 'color', value: '#ffff00', title: 'Highlight', oninput: (e) => cmd('hiliteColor', e.target.value) });
  tools.append(
    btn('↶', 'undo', null, 'Undo'), btn('↷', 'redo', null, 'Redo'), sep(), styleSel, fontSel, sizeSel, sep(),
    A.el('button', { text: 'B', title: 'Bold', style: 'font-weight:700', onmousedown: (e) => e.preventDefault(), onclick: () => cmd('bold') }),
    A.el('button', { text: 'I', title: 'Italic', style: 'font-style:italic', onmousedown: (e) => e.preventDefault(), onclick: () => cmd('italic') }),
    A.el('button', { text: 'U', title: 'Underline', style: 'text-decoration:underline', onmousedown: (e) => e.preventDefault(), onclick: () => cmd('underline') }),
    A.el('button', { text: 'S', title: 'Strikethrough', style: 'text-decoration:line-through', onmousedown: (e) => e.preventDefault(), onclick: () => cmd('strikeThrough') }),
    btn('x₂', 'subscript'), btn('x²', 'superscript'), fg, hl, sep(),
    btn('⇤', 'justifyLeft', null, 'Align left'), btn('↔', 'justifyCenter', null, 'Center'), btn('⇥', 'justifyRight', null, 'Align right'), btn('☰', 'justifyFull', null, 'Justify'), sep(),
    btn('• List', 'insertUnorderedList'), btn('1. List', 'insertOrderedList'), btn('⇥ Indent', 'indent'), btn('⇤ Outdent', 'outdent'), sep(),
    A.el('button', { text: 'Link', onmousedown: (e) => e.preventDefault(), onclick: () => { const u = prompt('Link URL (https://…)'); if (u && /^(https?:|mailto:)/i.test(u)) cmd('createLink', u); } }),
    A.el('button', { text: 'Image', onmousedown: (e) => e.preventDefault(), onclick: () => { const u = prompt('Image URL (https://…)'); if (u && /^https:\/\//i.test(u)) cmd('insertImage', u); } }),
    A.el('button', { text: 'Table', onmousedown: (e) => e.preventDefault(), onclick: () => {
      const n = (r, c, t) => `<table>${('<tr>' + `<${t}><br></${t}>`.repeat(c) + '</tr>').repeat(r)}</table><p><br></p>`;
      cmd('insertHTML', n(3, 3, 'td'));
    } }),
    btn('―', 'insertHorizontalRule', null, 'Horizontal line'), btn('Clear fmt', 'removeFormat'));

  /* ---- paste sanitising ---- */
  page.addEventListener('paste', (e) => {
    e.preventDefault();
    const html = e.clipboardData.getData('text/html');
    if (html) document.execCommand('insertHTML', false, A.sanitizeHtml(html));
    else document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
  });

  /* ---- saving ---- */
  async function save() {
    if (saving) return;
    saving = true; status.textContent = 'Saving…';
    const html = page.innerHTML;
    const body = { html };
    if (titleDirty) body.title = title.value;
    try {
      const r = await A.api('PUT', '/docs/' + id, body);
      rev = r.doc.rev;
      if (page.innerHTML === html) dirty = false;
      titleDirty = false;
      status.textContent = 'Saved';
    } catch (e) { status.textContent = 'Save failed: ' + e.message; }
    saving = false;
    if (dirty) queueSave();
  }
  const queueSave = A.debounce(save, 500);
  page.addEventListener('input', () => { dirty = true; status.textContent = 'Editing…'; queueSave(); });
  title.addEventListener('input', () => { titleDirty = true; dirty = true; document.title = title.value + ' - Adeptly 180'; queueSave(); });

  /* ---- live updates from collaborators ---- */
  function caretOffset() {
    const s = getSelection();
    if (!s.rangeCount || !page.contains(s.anchorNode)) return null;
    const r = document.createRange();
    r.selectNodeContents(page); r.setEnd(s.anchorNode, s.anchorOffset);
    return r.toString().length;
  }
  function restoreCaret(off) {
    const w = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
    let n, left = off;
    while ((n = w.nextNode())) {
      if (left <= n.length) { const r = document.createRange(); r.setStart(n, left); r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return; }
      left -= n.length;
    }
  }
  setInterval(async () => {
    if (dirty || saving || document.hidden) return;
    try {
      const r = await A.api('GET', `/docs/${id}?since=${rev}`);
      if (r.unchanged || dirty || saving) return;
      const d = r.doc;
      rev = d.rev;
      renderPeople(d);
      if (document.activeElement !== title) title.value = d.title;
      const incoming = A.sanitizeHtml(d.content.html);
      const off = caretOffset();
      page.innerHTML = incoming;
      if (off !== null) restoreCaret(off);
      status.textContent = 'Updated live';
    } catch { /* retry next tick */ }
  }, 1500);

  window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
})();
