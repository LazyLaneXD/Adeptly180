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
        let mode = 'login';
        const err = A.el('div', { class: 'msg err' });
        const name = A.el('input', { placeholder: 'Your name', maxlength: '80', autocomplete: 'name' });
        const nameField = A.el('div', {}, A.el('label', { text: 'Name' }), name);
        const email = A.el('input', { type: 'email', placeholder: 'you@example.com', maxlength: '200', autocomplete: 'email', required: 'required' });
        const pass = A.el('input', { type: 'password', placeholder: 'Password', maxlength: '200', autocomplete: 'current-password', required: 'required' });
        const tabL = A.el('button', { type: 'button', class: 'tab sel', text: 'Log in' });
        const tabS = A.el('button', { type: 'button', class: 'tab', text: 'Sign up' });
        const go = A.el('button', { class: 'btn', type: 'submit', text: 'Log in' });
        const setMode = (m) => {
          mode = m;
          err.textContent = '';
          nameField.style.display = m === 'signup' ? '' : 'none';
          tabL.classList.toggle('sel', m === 'login');
          tabS.classList.toggle('sel', m === 'signup');
          go.textContent = m === 'login' ? 'Log in' : 'Create account';
          pass.setAttribute('autocomplete', m === 'login' ? 'current-password' : 'new-password');
          pass.setAttribute('placeholder', m === 'login' ? 'Password' : 'Choose a password (6+ characters)');
        };
        tabL.addEventListener('click', () => setMode('login'));
        tabS.addEventListener('click', () => setMode('signup'));
        const form = A.el('form', {}, A.el('div', { class: 'tabs' }, tabL, tabS), err,
          nameField, A.el('label', { text: 'Email' }), email, A.el('label', { text: 'Password' }), pass,
          A.el('div', { class: 'row' }, go));
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          err.textContent = '';
          go.disabled = true;
          try {
            const body = mode === 'login'
              ? { email: email.value, password: pass.value }
              : { name: name.value, email: email.value, password: pass.value };
            const r = await A.api('POST', mode === 'login' ? '/auth/login' : '/auth/signup', body);
            localStorage.setItem(TOKEN_KEY, r.token);
            close();
            resolve(r.user);
          } catch (ex) {
            err.textContent = ex.message;
            if (ex.status === 409) setMode('login');
          }
          go.disabled = false;
        });
        setMode('login');
        box.append(A.el('h3', { text: 'Welcome to Adeptly 180' }),
          A.el('p', { text: 'Log in or create an account — your documents stay tied to your account, so they are always here when you come back.' }), form);
      });
    });
  };

  A.topbar = function (user, extra) {
    const bar = A.el('div', { class: 'top' }, A.el('a', { class: 'logo', href: '/', text: 'Adeptly 180' }),
      A.el('a', { href: '/otdf', text: 'OTDF' }), A.el('a', { href: '/opdf', text: 'OPDF' }),
      A.el('a', { href: '/adeptcode', text: 'ADEPTCODE' }), A.el('a', { href: '/classora', text: 'Classora' }), A.el('span', { class: 'sp' }));
    if (user) bar.append(A.el('span', { class: 'who', text: user.name }));
    if (extra) bar.append(extra);
    return bar;
  };

  // Shows the public read-only link for a document: enables public sharing if
  // needed (owner only), then offers a clickable link + Copy button.
  A.publicLinkDialog = async function (docId, isOwner, isPublic) {
    try {
      if (!isPublic) {
        if (!isOwner) throw new Error('Only the owner can share this publicly.');
        await A.api('PUT', '/docs/' + docId, { public: true });
      }
      const link = location.origin + '/view?id=' + docId;
      modal((box, close) => {
        const copy = A.el('button', {
          class: 'btn small ghost', text: 'Copy link', onclick: async (ev) => {
            ev.preventDefault();
            ev.target.textContent = (await A.copyText(link)) ? 'Copied!' : 'Copy failed';
          },
        });
        const linkBox = A.el('div', { class: 'sharelink' },
          A.el('a', { href: link, target: '_blank', rel: 'noopener noreferrer', text: link }), copy);
        box.append(A.el('h3', { text: 'Public view' }),
          A.el('p', { text: 'Anyone with this link can view a read-only copy — no account needed.' }),
          linkBox, A.el('div', { class: 'row' }, A.el('button', { class: 'btn', text: 'Done', onclick: close })));
      });
      return true;
    } catch (e) {
      modal((box, close) => {
        box.append(A.el('h3', { text: 'Public view' }), A.el('div', { class: 'msg err', text: e.message }),
          A.el('div', { class: 'row' }, A.el('button', { class: 'btn', text: 'OK', onclick: close })));
      });
      return false;
    }
  };

  A.copyText = async function (t) {
    try { await navigator.clipboard.writeText(t); return true; } catch { /* fall through */ }
    const ta = A.el('textarea', { style: 'position:fixed;opacity:0;pointer-events:none' });
    ta.value = t;
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { /* ignore */ }
    ta.remove();
    return ok;
  };

  // Renders collaborator chips with online dots + typing state.
  // people: [{ id, name, typing }] from the sync endpoint. Returns a "who is typing" label.
  A.renderPeople = function (container, doc, people, selfId) {
    container.textContent = '';
    const byId = new Map((people || []).map((p) => [p.id, p]));
    const members = [{ id: doc.ownerId, name: doc.owner }, ...(doc.collaborators || [])];
    for (const p of members) {
      const st = byId.get(p.id);
      const chip = A.el('span', {
        class: 'chip' + (st && st.typing ? ' typing' : ''),
        title: p.name + (st ? (st.typing ? ' — typing…' : ' — online now') : ''),
        text: A.initials(p.name),
      });
      if (st) chip.append(A.el('i', { class: 'dot' }));
      container.append(chip);
    }
    const typing = members.filter((p) => p.id !== selfId && byId.get(p.id) && byId.get(p.id).typing).map((p) => p.name);
    if (!typing.length) return '';
    return typing.length === 1 ? `${typing[0]} is typing…` : `${typing.slice(0, -1).join(', ')} and ${typing[typing.length - 1]} are typing…`;
  };

  A.shareDialog = function (docId) {
    modal((box, close) => {
      const name = A.el('input', { placeholder: "Friend's name", maxlength: '80' });
      const email = A.el('input', { type: 'email', placeholder: "friend@example.com", maxlength: '200' });
      const msg = A.el('div', { class: 'msg' });
      const linkBox = A.el('div', { class: 'sharelink', style: 'display:none' });
      const send = A.el('button', {
        class: 'btn', text: 'Send invite', onclick: async () => {
          msg.className = 'msg'; msg.textContent = 'Sending…';
          linkBox.style.display = 'none';
          try {
            const r = await A.api('POST', `/docs/${docId}/invite`, { friendName: name.value, friendEmail: email.value });
            msg.className = r.emailSent ? 'msg' : 'msg err';
            msg.textContent = r.emailSent
              ? 'Invite emailed! They can join once they click the link. You can also share it directly:'
              : `Email could not be sent (${r.error || 'unknown error'}). Share this link instead:`;
            const copy = A.el('button', {
              class: 'btn small ghost', text: 'Copy link', onclick: async (ev) => {
                ev.preventDefault();
                ev.target.textContent = (await A.copyText(r.link)) ? 'Copied!' : 'Copy failed';
              },
            });
            linkBox.textContent = '';
            linkBox.append(A.el('a', { href: r.link, target: '_blank', rel: 'noopener noreferrer', text: r.link }), copy);
            linkBox.style.display = 'flex';
          } catch (e) { msg.className = 'msg err'; msg.textContent = e.message; }
        },
      });
      box.append(A.el('h3', { text: 'Invite a friend' }), A.el('p', { text: 'They get an email with a link; once they open and accept it you can edit together live.' }),
        A.el('label', { text: "Friend's name" }), name, A.el('label', { text: "Friend's email" }), email, msg, linkBox,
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
