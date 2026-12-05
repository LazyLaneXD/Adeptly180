(function () {
  const A = (window.A = {});
  const TOKEN_KEY = 'a180_token';

  A.el = function (tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
    }
    kids.flat().forEach((c) => e.append(c));
    return e;
  };

  A.api = async function (method, path, body) {
    const token = localStorage.getItem(TOKEN_KEY);
    const res = await fetch('/api' + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = {};
    try { data = await res.json(); } catch { /* ignore */ }
    if (!res.ok) {
      const err = new Error(data.error || 'Request failed');
      err.status = res.status;
      throw err;
    }
    return data;
  };

  function modal(build) {
    const bg = A.el('div', { class: 'modal-bg' });
    const box = A.el('div', { class: 'modal' });
    bg.append(box);
    document.body.append(bg);
    const close = () => bg.remove();
    build(box, close);
    return close;
  }
  A.modal = modal;

  A.ensureUser = function () {
    return new Promise(async (resolve) => {
      if (localStorage.getItem(TOKEN_KEY)) {
        try { resolve((await A.api('GET', '/me')).user); return; } catch (e) { if (e.status !== 401) { resolve(null); return; } localStorage.removeItem(TOKEN_KEY); }
      }
      modal((box, close) => {
        const name = A.el('input', { placeholder: 'Your name', maxlength: '80' });
        const email = A.el('input', { type: 'email', placeholder: 'you@example.com', maxlength: '200' });
        const err = A.el('div', { class: 'msg err' });
        const go = A.el('button', {
          class: 'btn', text: 'Continue', onclick: async () => {
            err.textContent = '';
            try {
              const r = await A.api('POST', '/session', { name: name.value, email: email.value });
              localStorage.setItem(TOKEN_KEY, r.token);
              close();
              resolve(r.user);
            } catch (e) { err.textContent = e.message; }
          },
        });
        box.append(A.el('h3', { text: 'Welcome to Adeptly 180' }), A.el('p', { text: 'Tell us who you are so collaborators can see your name.' }),
          A.el('label', { text: 'Name' }), name, A.el('label', { text: 'Email' }), email, err, A.el('div', { class: 'row' }, go));
      });
    });
  };

  A.topbar = function (user, extra) {
    const bar = A.el('div', { class: 'top' }, A.el('a', { class: 'logo', href: '/', text: 'Adeptly 180' }),
      A.el('a', { href: '/otdf', text: 'OTDF' }), A.el('a', { href: '/opdf', text: 'OPDF' }), A.el('span', { class: 'sp' }));
    if (user) bar.append(A.el('span', { class: 'who', text: user.name }));
    if (extra) bar.append(extra);
    return bar;
  };

  A.shareDialog = function (docId) {
    modal((box, close) => {
      const name = A.el('input', { placeholder: "Friend's name", maxlength: '80' });
      const email = A.el('input', { type: 'email', placeholder: "friend@example.com", maxlength: '200' });
      const msg = A.el('div', { class: 'msg' });
      const send = A.el('button', {
        class: 'btn', text: 'Send invite', onclick: async () => {
          msg.className = 'msg'; msg.textContent = 'Sending…';
          try {
            const r = await A.api('POST', `/docs/${docId}/invite`, { friendName: name.value, friendEmail: email.value });
            msg.textContent = r.emailSent ? 'Invite emailed! They can join once they click the link.' : `Email could not be sent (${r.error || 'unknown error'}). Share this link instead: ${r.link}`;
          } catch (e) { msg.className = 'msg err'; msg.textContent = e.message; }
        },
      });
      box.append(A.el('h3', { text: 'Invite a friend' }), A.el('p', { text: 'They get an email with a link; once they open and accept it you can edit together live.' }),
        A.el('label', { text: "Friend's name" }), name, A.el('label', { text: "Friend's email" }), email, msg,
        A.el('div', { class: 'row' }, A.el('button', { class: 'btn ghost', text: 'Close', onclick: close }), send));
    });
  };

  const TAGS = new Set('p div span br b strong i em u s strike h1 h2 h3 h4 h5 h6 ul ol li blockquote a img hr table thead tbody tr td th font pre code sub sup'.split(' '));
  const ATTRS = { a: ['href'], img: ['src', 'alt'], td: ['colspan', 'rowspan'], th: ['colspan', 'rowspan'], font: ['color', 'face', 'size'] };
  function clean(node) {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3) continue;
      if (child.nodeType !== 1) { child.remove(); continue; }
      const tag = child.tagName.toLowerCase();
      if (!TAGS.has(tag)) {
        if (['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'template'].includes(tag)) { child.remove(); continue; }
        clean(child);
        child.replaceWith(...Array.from(child.childNodes));
        continue;
      }
      for (const a of Array.from(child.attributes)) {
        const n = a.name.toLowerCase();
        let ok = (ATTRS[tag] || []).includes(n) || n === 'style' || n === 'align';
        if (ok && n === 'href') ok = /^(https?:|mailto:)/i.test(a.value.trim());
        if (ok && n === 'src') ok = /^(https:|data:image\/(png|jpe?g|gif|webp);base64,)/i.test(a.value.trim());
        if (ok && n === 'style') ok = !/url\s*\(|expression|javascript:|@import|position\s*:/i.test(a.value);
        if (!ok) child.removeAttribute(a.name);
      }
      if (tag === 'a') { child.setAttribute('target', '_blank'); child.setAttribute('rel', 'noopener noreferrer'); }
      clean(child);
    }
  }
  A.sanitizeHtml = function (html) {
    const doc = new DOMParser().parseFromString('<body>' + html + '</body>', 'text/html');
    clean(doc.body);
    return doc.body.innerHTML;
  };

  A.fmtDate = (t) => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  A.initials = (n) => (n || '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  A.debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
})();
