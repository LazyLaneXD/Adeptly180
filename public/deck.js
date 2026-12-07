(async function () {
  const W = 960, H = 540;
  const id = new URLSearchParams(location.search).get('id');
  const user = await A.ensureUser();
  if (!user) return;
  document.getElementById('top').replaceWith(A.topbar(user));
  const bar = document.getElementById('bar'), tools = document.getElementById('tools');
  const thumbsEl = document.getElementById('thumbs'), stageWrap = document.getElementById('stage');

  let doc;
  try { doc = (await A.api('GET', '/docs/' + encodeURIComponent(id))).doc; } catch (e) { stageWrap.textContent = e.message; return; }
  if (doc.type === 'otdf') { location.href = '/editor?id=' + id; return; }
  if (doc.type === 'code') { location.href = '/code?id=' + id; return; }
  document.title = doc.title + ' - Adeptly 180';

  let slides = doc.content.slides, rev = doc.rev;
  let curId = slides[0].id, selEl = null, busy = false, saving = false, titleDirty = false;
  let lastDragEnd = 0, lastSelChange = 0, lastTypeAt = 0;
  let editing = null;
  const markTyping = () => { lastTypeAt = Date.now(); };
  const dirty = new Set(), deleted = new Set();
  let orderDirty = false, scale = 1;
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const cur = () => slides.find((s) => s.id === curId) || slides[0];
  const selected = () => cur().elements.find((e) => e.id === selEl);
  const IMG_OK = /^(https:\/\/|data:image\/(png|jpe?g|gif|webp);base64,)/i;

  /* ---- rendering ---- */
  function renderSlide(slide, sc, interactive) {
    const root = A.el('div', { class: 'slide' });
    root.style.cssText = `width:${W}px;height:${H}px;background:${slide.bg};transform:scale(${sc})`;
    slide.elements.forEach((e) => {
      const n = A.el('div', { class: 'el ' + e.type });
      n.dataset.id = e.id;
      n.style.cssText = `left:${e.x}px;top:${e.y}px;width:${e.w}px;height:${e.h}px`;
      if (e.type === 'text') {
        n.style.fontFamily = `"${String(e.font).replace(/["\\;]/g, '')}", sans-serif`;
        n.style.fontSize = e.size + 'px'; n.style.color = e.color; n.style.textAlign = e.align;
        n.style.fontWeight = e.bold ? '700' : '400'; n.style.fontStyle = e.italic ? 'italic' : 'normal';
        n.textContent = e.text;
      } else if (e.type === 'image') {
        if (IMG_OK.test(e.src || '')) { const i = A.el('img'); i.src = e.src; i.style.cssText = 'width:100%;height:100%;object-fit:contain;pointer-events:none'; i.alt = ''; n.append(i); }
      } else {
        n.style.background = e.fill;
        if (e.type === 'ellipse') n.style.borderRadius = '50%';
      }
      if (interactive) {
        if (e.id === selEl) { n.classList.add('sel'); n.append(A.el('div', { class: 'rz' })); }
        n.addEventListener('pointerdown', (ev) => startDrag(ev, e, n));
        if (e.type === 'text') {
          n.addEventListener('dblclick', () => startEdit(e, n));
          n.addEventListener('click', () => {
            if (selEl === e.id && !n.classList.contains('editing') && Date.now() - lastDragEnd > 250 && Date.now() - lastSelChange > 350) startEdit(e, n);
          });
        }
      }
      root.append(n);
    });
    return root;
  }

  function fit() {
    const r = stageWrap.getBoundingClientRect();
    scale = Math.max(0.2, Math.min((r.width - 40) / W, (r.height - 40) / H));
  }

  function renderStage() {
    fit();
    stageWrap.textContent = '';
    const box = A.el('div', { style: `width:${W * scale}px;height:${H * scale}px;position:relative;box-shadow:0 2px 12px rgba(0,0,0,.25);overflow:hidden` });
    const s = renderSlide(cur(), scale, true);
    s.addEventListener('pointerdown', (ev) => { if (ev.target === s) { selEl = null; renderStage(); syncTools(); } });
    box.append(s);
    stageWrap.append(box);
  }

  function renderThumbs() {
    thumbsEl.textContent = '';
    slides.forEach((s, i) => {
      const t = A.el('div', { class: 'thumb' + (s.id === curId ? ' sel' : ''), onclick: () => { curId = s.id; selEl = null; renderAll(); } });
      t.append(renderSlide(s, 168 / W, false), A.el('span', { class: 'n', text: String(i + 1) }));
      thumbsEl.append(t);
    });
  }
  function renderAll() { renderThumbs(); renderStage(); syncTools(); }

  /* ---- dirty tracking & saving ---- */
  const queueSave = A.debounce(save, 400);
  function touch(slideId) { dirty.add(slideId || curId); markTyping(); status.textContent = 'Editing…'; queueSave(); }

  async function save() {
    if (saving) { queueSave(); return; }
    if (!dirty.size && !deleted.size && !orderDirty && !titleDirty) return;
    saving = true; status.textContent = 'Saving…';
    const sent = [...dirty], del = [...deleted];
    const patch = { slides: {}, deleted: del, order: orderDirty ? slides.map((s) => s.id) : undefined };
    sent.forEach((sid) => { const s = slides.find((x) => x.id === sid); if (s) patch.slides[sid] = s; });
    const body = { patch };
    if (titleDirty) body.title = title.value;
    const hadOrder = orderDirty, hadTitle = titleDirty;
    sent.forEach((x) => dirty.delete(x)); del.forEach((x) => deleted.delete(x)); orderDirty = false; titleDirty = false;
    try {
      const r = await A.api('PUT', '/docs/' + id, body);
      rev = r.doc.rev;
      merge(r.doc);
      status.textContent = 'Saved';
    } catch (e) {
      sent.forEach((x) => dirty.add(x)); del.forEach((x) => deleted.add(x)); orderDirty = orderDirty || hadOrder; titleDirty = titleDirty || hadTitle;
      status.textContent = 'Save failed: ' + e.message;
    }
    saving = false;
  }

  function merge(remote) {
    const before = JSON.stringify(slides) + curId + selEl;
    const local = new Map(slides.map((s) => [s.id, s]));
    const rem = new Map(remote.content.slides.map((s) => [s.id, s]));
    const out = new Map();
    const baseOrder = orderDirty ? slides.map((s) => s.id) : remote.content.slides.map((s) => s.id);
    baseOrder.forEach((sid) => {
      if (dirty.has(sid) && local.has(sid)) out.set(sid, local.get(sid));
      else if (rem.has(sid)) {
        // Keep the local object when nothing actually changed, so open edit/drag
        // sessions don't lose their object identity mid-flight.
        const l = local.get(sid), r = rem.get(sid);
        out.set(sid, l && JSON.stringify(l) === JSON.stringify(r) ? l : r);
      }
    });
    rem.forEach((s, sid) => { if (!out.has(sid) && !deleted.has(sid)) out.set(sid, s); });
    local.forEach((s, sid) => { if (dirty.has(sid) && !out.has(sid)) out.set(sid, s); });
    const next = [...out.values()];
    if (next.length) slides = next;
    if (!slides.some((s) => s.id === curId)) { curId = slides[0].id; selEl = null; }
    if (selEl && !cur().elements.some((e) => e.id === selEl)) selEl = null;
    curDoc = remote;
    renderPeople();
    if (document.activeElement !== title) title.value = remote.title;
    if (JSON.stringify(slides) + curId + selEl !== before) { renderAll(); if (presenting) drawPresent(); }
  }

  /* ---- header ---- */
  const title = A.el('input', { class: 'title-in', value: doc.title, maxlength: '200', 'aria-label': 'Title' });
  const badge = A.el('span', { class: 'badge', text: 'Presentation' });
  const status = A.el('span', { class: 'status', text: 'Saved' });
  const typingEl = A.el('span', { class: 'typing-label' });
  const people = A.el('div', { class: 'people' });
  let curDoc = doc, lastPeople = [];
  function renderPeople() {
    typingEl.textContent = A.renderPeople(people, curDoc, lastPeople, user.id);
  }
  renderPeople();
  title.addEventListener('input', () => { titleDirty = true; markTyping(); document.title = title.value + ' - Adeptly 180'; status.textContent = 'Editing…'; queueSave(); });
  bar.append(title, badge, status, typingEl, A.el('span', { style: 'flex:1' }), people,
    A.el('button', { class: 'btn small ghost', text: '▶ Present', onclick: () => present() }),
    A.el('button', { class: 'btn small ghost', text: '🔗 Public view', onclick: () => A.publicLinkDialog(id, doc.isOwner, curDoc.public) }),
    ...(doc.isOwner ? [A.el('button', { class: 'btn small', style: 'background:#1769d2;border-color:#1769d2', text: 'Assign to Classora', onclick: () => A.classoraAssignDialog(id, title.value, 'opdf') })] : []),
    A.el('button', { class: 'btn small', text: 'Invite', onclick: () => A.shareDialog(id) }),
    delBtn());
  function delBtn() {
    const b = A.el('button', { class: 'btn small ghost danger', text: 'Delete' });
    if (!doc.isOwner) { b.disabled = true; b.title = 'Only the owner can delete this'; b.style.opacity = '.45'; b.style.cursor = 'not-allowed'; return b; }
    b.onclick = async () => {
      if (!confirm(`Delete "${title.value}" for everyone? This cannot be undone.`)) return;
      try { await A.api('DELETE', '/docs/' + id); location.href = '/opdf'; } catch (e) { alert(e.message); }
    };
    return b;
  }

  /* ---- toolbar ---- */
  const FONTS = ['Arial', 'Times New Roman', 'Georgia', 'Courier New', 'Verdana', 'Trebuchet MS', 'Roboto', 'Open Sans', 'Lato', 'Montserrat', 'Merriweather', 'Playfair Display', 'Lora', 'Oswald', 'Pacifico', 'Source Code Pro'];
  const tb = (label, fn, tip) => A.el('button', { text: label, title: tip || label, onclick: fn });
  const sep = () => A.el('span', { class: 'sep' });
  const tl = (t) => A.el('span', { class: 'tl', text: t });
  const newEl = (extra) => {
    const e = Object.assign({ id: uid(), x: 300, y: 200, w: 300, h: 100 }, extra);
    cur().elements.push(e); selEl = e.id; touch(); renderAll();
    if (e.type === 'text') {
      const node = stageWrap.querySelector(`[data-id="${e.id}"]`);
      if (node) { startEdit(e, node); document.execCommand('selectAll', false); }
    }
    return e;
  };
  const mod = (fn) => { const e = selected(); if (!e) return; fn(e); touch(); renderAll(); };
  const fontSel = A.el('select', { title: 'Font', style: 'width:130px', onchange: (ev) => mod((e) => { if (e.type === 'text') e.font = ev.target.value; }) });
  FONTS.forEach((f) => fontSel.append(A.el('option', { value: f, text: f })));
  const sizeIn = A.el('input', { type: 'number', min: '6', max: '400', value: '24', title: 'Font size', style: 'width:64px;height:30px', onchange: (ev) => mod((e) => { if (e.type === 'text') e.size = Math.min(400, Math.max(6, +ev.target.value || 24)); }) });
  const colorIn = A.el('input', { type: 'color', title: 'Text color / shape fill', value: '#000000', oninput: (ev) => mod((e) => { if (e.type === 'text') e.color = ev.target.value; else if (e.fill !== undefined) e.fill = ev.target.value; }) });
  const bgIn = A.el('input', { type: 'color', title: 'Slide background', value: '#ffffff', oninput: (ev) => { cur().bg = ev.target.value; touch(); renderAll(); } });
  const fileIn = A.el('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', style: 'display:none', onchange: (ev) => {
    const f = ev.target.files[0]; ev.target.value = '';
    if (!f) return;
    if (f.size > 900 * 1024) { alert('Image must be under 900 KB (or use an image URL).'); return; }
    const r = new FileReader();
    r.onload = () => newEl({ type: 'image', src: r.result, w: 400, h: 300 });
    r.readAsDataURL(f);
  } });
  const move = (d) => {
    const i = slides.findIndex((s) => s.id === curId), j = i + d;
    if (j < 0 || j >= slides.length) return;
    [slides[i], slides[j]] = [slides[j], slides[i]]; orderDirty = true; touch(); renderAll();
  };
  tools.append(
    tl('Slides'),
    tb('+ Slide', () => {
      const s = { id: uid(), bg: '#ffffff', elements: [] };
      slides.splice(slides.findIndex((x) => x.id === curId) + 1, 0, s); curId = s.id; selEl = null; orderDirty = true; touch(s.id); renderAll();
    }, 'New slide'),
    tb('Duplicate', () => {
      const c = JSON.parse(JSON.stringify(cur())); c.id = uid(); c.elements.forEach((e) => { e.id = uid(); });
      slides.splice(slides.findIndex((x) => x.id === curId) + 1, 0, c); curId = c.id; selEl = null; orderDirty = true; touch(c.id); renderAll();
    }),
    tb('Delete slide', () => {
      if (slides.length < 2) { alert('A presentation needs at least one slide.'); return; }
      const i = slides.findIndex((s) => s.id === curId);
      deleted.add(curId); dirty.delete(curId); slides.splice(i, 1); curId = slides[Math.min(i, slides.length - 1)].id; selEl = null; orderDirty = true; touch(); renderAll();
    }),
    tb('↑', () => move(-1), 'Move slide up'), tb('↓', () => move(1), 'Move slide down'), bgIn, sep(),
    tl('Add'),
    tb('Text', () => newEl({ type: 'text', text: 'Text', font: 'Arial', size: 28, color: '#000000', bold: false, italic: false, align: 'left' }), 'Add text box'),
    tb('▭', () => newEl({ type: 'rect', fill: '#111111', w: 240, h: 140 }), 'Add rectangle'),
    tb('◯', () => newEl({ type: 'ellipse', fill: '#888888', w: 200, h: 200 }), 'Add ellipse'),
    tb('Image URL', () => { const u = prompt('Image URL (https://…)'); if (u && /^https:\/\//i.test(u)) newEl({ type: 'image', src: u, w: 400, h: 300 }); }),
    tb('Upload', () => fileIn.click(), 'Upload image'), fileIn, sep(),
    tl('Format'), fontSel, sizeIn, colorIn,
    tb('B', () => mod((e) => { e.bold = !e.bold; }), 'Bold'), tb('I', () => mod((e) => { e.italic = !e.italic; }), 'Italic'),
    tb('⇤', () => mod((e) => { e.align = 'left'; }), 'Left'), tb('↔', () => mod((e) => { e.align = 'center'; }), 'Center'), tb('⇥', () => mod((e) => { e.align = 'right'; }), 'Right'), sep(),
    tl('Arrange'),
    tb('To front', () => mod((e) => { const a = cur().elements; a.splice(a.indexOf(e), 1); a.push(e); })),
    tb('To back', () => mod((e) => { const a = cur().elements; a.splice(a.indexOf(e), 1); a.unshift(e); })),
    tb('Delete', () => deleteSel(), 'Delete selected element'));
  function syncTools() {
    const e = selected();
    if (!e) return;
    if (e.type === 'text') { fontSel.value = e.font; sizeIn.value = e.size; colorIn.value = e.color; }
    else if (e.fill) colorIn.value = e.fill;
    bgIn.value = cur().bg;
  }
  function deleteSel() { const e = selected(); if (!e) return; const a = cur().elements; a.splice(a.indexOf(e), 1); selEl = null; touch(); renderAll(); }

  /* ---- drag, resize, text edit ---- */
  function startDrag(ev, e, node) {
    if (node.classList.contains('editing')) return;
    ev.preventDefault();
    const isResize = ev.target.classList.contains('rz');
    const changedSel = selEl !== e.id;
    selEl = e.id;
    if (changedSel) {
      lastSelChange = Date.now();
      renderStage(); syncTools(); node = stageWrap.querySelector(`[data-id="${e.id}"]`);
      if (e.type === 'text') status.textContent = 'Selected — click again, press Enter, or double-click to edit';
    }
    busy = true;
    const sx = ev.clientX, sy = ev.clientY, ox = e.x, oy = e.y, ow = e.w, oh = e.h;
    let moved = false;
    const mv = (m) => {
      const dx = (m.clientX - sx) / scale, dy = (m.clientY - sy) / scale;
      if (Math.abs(dx) + Math.abs(dy) > 1) moved = true;
      if (isResize) { e.w = Math.max(20, Math.round(ow + dx)); e.h = Math.max(20, Math.round(oh + dy)); }
      else { e.x = Math.round(ox + dx); e.y = Math.round(oy + dy); }
      node.style.cssText = node.style.cssText.replace(/left:[^;]+;top:[^;]+;width:[^;]+;height:[^;]+/, `left:${e.x}px;top:${e.y}px;width:${e.w}px;height:${e.h}px`);
    };
    const up = () => {
      removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      busy = false;
      if (moved) { lastDragEnd = Date.now(); touch(); renderAll(); }
    };
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }

  function commitEdit() {
    if (!editing) return;
    const { e, node } = editing;
    editing = null;
    busy = false;
    const t = (node.innerText || '').replace(/\n$/, '');
    // Re-resolve by id: a save/sync merge may have replaced the slide objects mid-edit.
    const live = cur().elements.find((x) => x.id === e.id) || e;
    if (t !== live.text) { live.text = t.slice(0, 20000); touch(); }
  }

  function startEdit(e, node) {
    if (editing && editing.node === node) return;
    commitEdit();
    busy = true;
    node.classList.add('editing');
    const rz = node.querySelector('.rz');
    if (rz) rz.remove();
    node.contentEditable = 'plaintext-only';
    if (node.contentEditable !== 'plaintext-only') node.contentEditable = 'true';
    // focus() resets the caret to the start, so check the existing selection first
    // (keeps the word selected by a double-click); otherwise place the caret at the end.
    const prevSel = getSelection();
    const selInside = prevSel.rangeCount > 0 && node.contains(prevSel.anchorNode);
    node.focus();
    if (!selInside) {
      const r = document.createRange();
      r.selectNodeContents(node);
      r.collapse(false);
      prevSel.removeAllRanges();
      prevSel.addRange(r);
    }
    node.addEventListener('input', markTyping);
    editing = { e, node };
    const done = () => {
      node.removeEventListener('blur', done);
      // Blur is unreliable here: clicking the slide background re-renders and removes
      // this node, and removed nodes never fire blur. The real commit already happened
      // in commitEdit() via the capture-phase pointerdown below.
      if (editing && editing.node === node) commitEdit();
      if (node.isConnected) renderAll();
    };
    node.addEventListener('blur', done);
    node.addEventListener('keydown', (k) => { if (k.key === 'Escape') node.blur(); });
  }

  // Commit any open text edit BEFORE anything else handles the click: slide-background
  // clicks, thumbnails, and toolbar buttons all re-render, which would otherwise destroy
  // the editing node without firing blur and silently discard the typed text.
  document.addEventListener('pointerdown', (ev) => {
    if (editing && !editing.node.contains(ev.target)) commitEdit();
  }, true);

  addEventListener('keydown', (k) => {
    if (presenting) return;
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName) || document.activeElement.isContentEditable) return;
    const e = selected();
    if (!e) return;
    const step = k.shiftKey ? 10 : 1;
    if (k.key === 'Delete' || k.key === 'Backspace') { k.preventDefault(); deleteSel(); }
    else if (e.type === 'text' && k.key === 'Enter') {
      k.preventDefault();
      const node = stageWrap.querySelector(`[data-id="${e.id}"]`);
      if (node) startEdit(e, node);
    } else if (e.type === 'text' && k.key.length === 1 && !k.ctrlKey && !k.metaKey && !k.altKey) {
      k.preventDefault();
      const node = stageWrap.querySelector(`[data-id="${e.id}"]`);
      if (node) { startEdit(e, node); document.execCommand('insertText', false, k.key); }
    }
    else if (k.key.startsWith('Arrow')) {
      k.preventDefault();
      if (k.key === 'ArrowLeft') e.x -= step; if (k.key === 'ArrowRight') e.x += step; if (k.key === 'ArrowUp') e.y -= step; if (k.key === 'ArrowDown') e.y += step;
      touch(); renderAll();
    }
  });
  addEventListener('resize', () => { if (!presenting) renderStage(); else drawPresent(); });

  /* ---- present ---- */
  let presenting = false, pIdx = 0, overlay = null;
  function drawPresent() {
    if (pIdx >= slides.length) pIdx = slides.length - 1;
    const sc = Math.min(innerWidth / W, innerHeight / H);
    overlay.textContent = '';
    const box = A.el('div', { style: `width:${W * sc}px;height:${H * sc}px;position:relative;overflow:hidden` });
    box.append(renderSlide(slides[pIdx], sc, false));
    overlay.append(box, A.el('div', { class: 'hint', text: `${pIdx + 1} / ${slides.length} · ← → to navigate · Esc to exit` }));
  }
  function present() {
    presenting = true; pIdx = Math.max(0, slides.findIndex((s) => s.id === curId));
    overlay = A.el('div', { class: 'present', tabindex: '0' });
    document.body.append(overlay);
    overlay.focus();
    if (overlay.requestFullscreen) overlay.requestFullscreen().catch(() => {});
    drawPresent();
    const next = (d) => { pIdx = Math.min(slides.length - 1, Math.max(0, pIdx + d)); drawPresent(); };
    const key = (k) => {
      if (k.key === 'ArrowRight' || k.key === ' ' || k.key === 'PageDown' || k.key === 'Enter') { k.preventDefault(); next(1); }
      else if (k.key === 'ArrowLeft' || k.key === 'PageUp' || k.key === 'Backspace') { k.preventDefault(); next(-1); }
      else if (k.key === 'Escape') exit();
    };
    const exit = () => {
      removeEventListener('keydown', key); document.removeEventListener('fullscreenchange', fsc);
      presenting = false; overlay.remove(); overlay = null;
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      curId = slides[pIdx].id; selEl = null; renderAll();
    };
    const fsc = () => { if (!document.fullscreenElement && presenting) exit(); };
    overlay.addEventListener('click', () => next(1));
    addEventListener('keydown', key);
    document.addEventListener('fullscreenchange', fsc);
  }

  /* ---- live updates + presence (who's online / typing) ---- */
  const sync = async () => {
    if (saving || document.hidden) return;
    try {
      const r = await A.api('POST', `/docs/${id}/sync`, { typing: Date.now() - lastTypeAt < 4000, rev });
      if (!r.unchanged && r.doc) curDoc = r.doc;
      lastPeople = r.people || [];
      renderPeople();
      if (r.unchanged || busy) return;
      rev = r.doc.rev;
      merge(r.doc);
      status.textContent = 'Updated live';
    } catch { /* retry next tick */ }
  };
  setInterval(sync, 2000);
  setTimeout(sync, 400);

  addEventListener('beforeunload', (e) => { if (dirty.size || deleted.size || orderDirty || titleDirty) { e.preventDefault(); e.returnValue = ''; } });
  renderAll();
})();
