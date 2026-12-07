/* Read-only public viewer: fetches /api/public/:id and renders the document
   without any sign-in. */
(async function () {
  const app = document.getElementById('app');
  const id = new URLSearchParams(location.search).get('id') || '';
  const top = A.topbar(null);
  top.append(A.el('a', { class: 'btn small ghost', href: '/', text: 'Make your own →', style: 'margin-left:8px' }));
  document.getElementById('top').replaceWith(top);

  let d;
  try { d = (await A.api('GET', '/public/' + encodeURIComponent(id))); }
  catch (e) {
    app.append(A.el('main', { class: 'hero' }, A.el('h2', { style: 'font-weight:300', text: e.message || 'Not found' }),
      A.el('p', { text: 'This link may have been turned off by its owner.' })));
    return;
  }
  document.title = d.title + ' - Adeptly 180';
  const W = 960, H = 540;

  if (d.type === 'otdf') {
    const area = A.el('div', { class: 'page-area' });
    const page = A.el('div', { class: 'page', style: 'min-height:0' });
    page.innerHTML = A.sanitizeHtml(d.content.html || '');
    area.append(page);
    app.append(head('Document'), area);
  } else if (d.type === 'opdf') {
    const slides = (d.content.slides || []);
    let idx = 0;
    const wrap = A.el('div', { class: 'stage-wrap', style: 'flex:1;min-height:0' });
    const hint = A.el('div', { class: 'status', style: 'text-align:center;padding:8px' });
    function renderSlideInto(slide, sc) {
      const root = A.el('div', { class: 'slide' });
      root.style.cssText = `width:${W}px;height:${H}px;background:${slide.bg};transform:scale(${sc})`;
      (slide.elements || []).forEach((e) => {
        const n = A.el('div', { class: 'el ' + e.type });
        n.style.cssText = `left:${e.x}px;top:${e.y}px;width:${e.w}px;height:${e.h}px`;
        if (e.type === 'text') {
          n.style.fontFamily = `"${String(e.font).replace(/["\\;]/g, '')}", sans-serif`;
          n.style.fontSize = e.size + 'px'; n.style.color = e.color; n.style.textAlign = e.align;
          n.style.fontWeight = e.bold ? '700' : '400'; n.style.fontStyle = e.italic ? 'italic' : 'normal';
          n.textContent = e.text;
        } else if (e.type === 'image') {
          if (/^(https:\/\/|data:image\/)/i.test(e.src || '')) { const i = A.el('img'); i.src = e.src; i.style.cssText = 'width:100%;height:100%;object-fit:contain'; i.alt = ''; n.append(i); }
        } else {
          n.style.background = e.fill;
          if (e.type === 'ellipse') n.style.borderRadius = '50%';
        }
        root.append(n);
      });
      return root;
    }
    function draw() {
      if (!slides.length) { wrap.textContent = ''; wrap.append(A.el('p', { class: 'empty', text: 'Empty presentation' })); return; }
      idx = Math.min(slides.length - 1, Math.max(0, idx));
      const r = wrap.getBoundingClientRect();
      const sc = Math.max(0.2, Math.min((r.width - 40) / W, (r.height - 40) / H));
      wrap.textContent = '';
      const box = A.el('div', { style: `width:${W * sc}px;height:${H * sc}px;position:relative;box-shadow:0 2px 12px rgba(0,0,0,.25);overflow:hidden;background:#fff` });
      box.append(renderSlideInto(slides[idx], sc));
      wrap.append(box);
      hint.textContent = `${idx + 1} / ${slides.length} · use ← → or click`;
    }
    wrap.addEventListener('click', () => { idx = Math.min(slides.length - 1, idx + 1); draw(); });
    addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === ' ') { idx = Math.min(slides.length - 1, idx + 1); draw(); }
      else if (e.key === 'ArrowLeft') { idx = Math.max(0, idx - 1); draw(); }
    });
    addEventListener('resize', draw);
    const col = A.el('div', { style: 'display:flex;flex-direction:column;height:calc(100vh - 60px)' }, wrap, hint);
    app.append(head('Presentation'), col);
    draw();
  } else {
    // code: render read-only with numbered lines per section
    const wrap = A.el('div', { class: 'wrap' });
    const code = (d.content && typeof d.content.code === 'string') ? d.content.code : '';
    const parts = [];
    if (d.content && typeof d.content === 'object' && (d.content.html || d.content.css || d.content.js)) {
      parts.push(['HTML', d.content.html || ''], ['CSS', d.content.css || ''], ['JS', d.content.js || '']);
    } else parts.push(['JS', code]);
    for (const [label, text] of parts) {
      if (!text.trim()) continue;
      const pre = A.el('pre', { class: 'viewcode' });
      pre.textContent = text;
      wrap.append(A.el('h3', { class: 'sect', text: label }), pre);
    }
    app.append(head('Code'), wrap);
  }

  function head(kind) {
    return A.el('div', { class: 'bar', style: 'background:rgba(255,255,255,.8)' },
      A.el('span', { style: 'font-weight:600;font-size:18px', text: d.title }),
      A.el('span', { class: 'badge', text: kind }),
      A.el('span', { class: 'badge shared', text: 'Read-only public view' }),
      A.el('span', { style: 'flex:1' }),
      A.el('span', { class: 'status', text: 'by ' + d.owner + ' · ' + A.fmtDate(d.updatedAt) }));
  }
})();
