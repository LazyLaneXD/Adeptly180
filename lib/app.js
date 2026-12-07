'use strict';
const crypto = require('crypto');
const store = require('./store');
const { sendInviteEmail } = require('./email');

const MAX_BODY = 4 * 1024 * 1024;
const MAX_HTML = 2 * 1024 * 1024;
const MAX_CODE = 512 * 1024;
const MAX_SLIDES = 200;
const MAX_ELEMENTS = 200;
const INVITE_TTL = 14 * 24 * 3600 * 1000;
const PRESENCE_TTL = 12 * 1000;
const EMAIL_RE = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const rid = (n = 9) => crypto.randomBytes(n).toString('base64url');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const hashPass = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('hex');
const passMatches = (pw, salt, hash) => {
  const a = Buffer.from(hashPass(pw, salt), 'hex');
  const b = Buffer.from(String(hash || ''), 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v, d, lo, hi) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
const color = (v, d) => (typeof v === 'string' && /^(#[0-9a-fA-F]{3,8}|transparent)$/.test(v) ? v : d);

function readBody(req) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') { try { return Promise.resolve(JSON.parse(req.body)); } catch { return Promise.reject(new HttpError(400, 'Invalid JSON')); } }
    if (Buffer.isBuffer(req.body)) req.body = req.body.toString('utf8');
    else return Promise.resolve(req.body);
    try { return Promise.resolve(JSON.parse(req.body)); } catch { return Promise.reject(new HttpError(400, 'Invalid JSON')); }
  }
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new HttpError(413, 'Body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(new HttpError(400, 'Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

function send(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

async function authUser(req) {
  const h = req.headers.authorization || '';
  const m = /^Bearer\s+(\S+)$/i.exec(h);
  if (!m) throw new HttpError(401, 'Not signed in');
  const uid = await store.get('session:' + sha(m[1]));
  const user = uid && (await store.get('user:' + uid));
  if (!user) throw new HttpError(401, 'Not signed in');
  return user;
}

const isMember = (doc, user) => doc.ownerId === user.id || doc.collaborators.some((c) => c.id === user.id);

async function loadDoc(id, user) {
  const doc = await store.get('doc:' + id);
  if (!doc || !isMember(doc, user)) throw new HttpError(404, 'Document not found');
  return doc;
}

function publicDoc(doc, user) {
  return {
    id: doc.id, type: doc.type, title: doc.title, rev: doc.rev, updatedAt: doc.updatedAt, createdAt: doc.createdAt,
    owner: doc.owner, ownerId: doc.ownerId, collaborators: doc.collaborators.map((c) => ({ id: c.id, name: c.name })),
    isOwner: doc.ownerId === user.id, content: doc.content, public: !!doc.public,
  };
}

async function updatePresence(docId, user, typing) {
  const key = 'presence:' + docId;
  const now = Date.now();
  const all = (await store.get(key)) || {};
  for (const [uid, p] of Object.entries(all)) {
    if (!p || now - p.ts > PRESENCE_TTL) delete all[uid];
  }
  all[user.id] = { name: user.name, typing: !!typing, ts: now };
  await store.set(key, all);
  return Object.entries(all).map(([uid, p]) => ({ id: uid, name: p.name, typing: !!p.typing }));
}

function cleanElement(e) {
  if (!e || typeof e !== 'object') return null;
  const type = ['text', 'rect', 'ellipse', 'image'].includes(e.type) ? e.type : 'text';
  const out = {
    id: str(e.id, 40) || rid(6), type,
    x: num(e.x, 0, -5000, 5000), y: num(e.y, 0, -5000, 5000),
    w: num(e.w, 100, 10, 5000), h: num(e.h, 50, 10, 5000),
  };
  if (type === 'text') {
    Object.assign(out, {
      text: str(e.text, 20000), font: str(e.font, 60) || 'Arial', size: num(e.size, 24, 6, 400),
      color: color(e.color, '#000000'), bold: !!e.bold, italic: !!e.italic,
      align: ['left', 'center', 'right'].includes(e.align) ? e.align : 'left',
    });
  } else if (type === 'image') {
    const src = str(e.src, 1500000);
    out.src = /^(https:\/\/|data:image\/(png|jpe?g|gif|webp);base64,)/i.test(src) ? src : '';
  } else {
    out.fill = color(e.fill, '#000000');
  }
  return out;
}

function cleanSlide(s, id) {
  if (!s || typeof s !== 'object') return null;
  const els = Array.isArray(s.elements) ? s.elements.slice(0, MAX_ELEMENTS).map(cleanElement).filter(Boolean) : [];
  return { id, bg: color(s.bg, '#ffffff'), elements: els };
}

function newContent(type) {
  if (type === 'code') {
    return {
      code: [
        '// AdeptCode - JavaScript that runs right here in your browser.',
        '// Press Run (or Ctrl+Enter) and watch the Code Output panel.',
        '',
        'function greet(name) {',
        "  return 'Hello, ' + name + '!';",
        '}',
        '',
        "console.log(greet('world'));",
        "console.log('2 + 2 =', 2 + 2);",
        '',
      ].join('\n'),
    };
  }
  if (type === 'opdf') {
    return {
      slides: [{
        id: rid(6), bg: '#ffffff', elements: [
          { id: rid(6), type: 'text', x: 80, y: 180, w: 800, h: 100, text: 'Click to add title', font: 'Arial', size: 54, color: '#000000', bold: true, italic: false, align: 'center' },
          { id: rid(6), type: 'text', x: 80, y: 300, w: 800, h: 60, text: 'Subtitle', font: 'Arial', size: 28, color: '#555555', bold: false, italic: false, align: 'center' },
        ],
      }],
    };
  }
  return { html: '<p><br></p>' };
}

function applyDeckPatch(content, patch) {
  const byId = new Map(content.slides.map((s) => [s.id, s]));
  if (Array.isArray(patch.deleted)) patch.deleted.forEach((id) => byId.delete(str(id, 40)));
  if (patch.slides && typeof patch.slides === 'object') {
    for (const [id, s] of Object.entries(patch.slides).slice(0, MAX_SLIDES)) {
      const key = str(id, 40);
      if (!key) continue;
      const c = cleanSlide(s, key);
      if (c) byId.set(key, c);
    }
  }
  let order = content.slides.map((s) => s.id).filter((id) => byId.has(id));
  if (Array.isArray(patch.order)) {
    const wanted = patch.order.map((x) => str(x, 40)).filter((id) => byId.has(id));
    const seen = new Set(wanted);
    order = wanted.concat(order.filter((id) => !seen.has(id)));
    order = [...new Set(order)];
  } else {
    const have = new Set(order);
    byId.forEach((_, id) => { if (!have.has(id)) order.push(id); });
  }
  if (!order.length) order = content.slides.slice(0, 1).map((s) => s.id);
  if (order.length > MAX_SLIDES) throw new HttpError(400, 'Too many slides');
  if (!order.length) { const n = newContent('opdf'); return n; }
  return { slides: order.map((id) => byId.get(id) || content.slides.find((s) => s.id === id)) };
}

function baseUrl(req) {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '');
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const proto = req.headers['x-forwarded-proto'] || 'http';
  return `${String(proto).split(',')[0]}://${req.headers.host}`;
}

async function route(req, res) {
  const u = new URL(req.url, 'http://localhost');
  const viaQuery = u.searchParams.get('path');
  const p = (viaQuery !== null ? '/' + viaQuery : u.pathname.replace(/^\/api(\/index)?/, '')).replace(/\/+$/, '') || '/';
  const parts = p.split('/').filter(Boolean);
  const m = req.method;

  if (m === 'GET' && p === '/health') return send(res, 200, { ok: true });

  const newSession = async (user) => {
    const token = rid(32);
    await store.set('session:' + sha(token), user.id);
    return token;
  };

  if (m === 'POST' && p === '/auth/signup') {
    const b = await readBody(req);
    const name = str(b.name, 80).trim();
    const email = str(b.email, 200).trim().toLowerCase();
    const password = str(b.password, 200);
    if (!name) throw new HttpError(400, 'Name is required');
    if (!EMAIL_RE.test(email)) throw new HttpError(400, 'A valid email is required');
    if (password.length < 6) throw new HttpError(400, 'Password must be at least 6 characters');
    if (await store.get('acct:' + email)) throw new HttpError(409, 'An account with this email already exists — log in instead');
    const user = { id: rid(12), name, email };
    const salt = rid(16);
    await store.set('acct:' + email, { id: user.id, name, email, salt, passHash: hashPass(password, salt), createdAt: Date.now() });
    await store.set('user:' + user.id, user);
    return send(res, 200, { token: await newSession(user), user });
  }

  if (m === 'POST' && p === '/auth/login') {
    const b = await readBody(req);
    const email = str(b.email, 200).trim().toLowerCase();
    const password = str(b.password, 200);
    const acct = await store.get('acct:' + email);
    if (!acct || !passMatches(password, acct.salt, acct.passHash)) throw new HttpError(401, 'Wrong email or password');
    let user = await store.get('user:' + acct.id);
    if (!user) {
      user = { id: acct.id, name: acct.name, email: acct.email };
      await store.set('user:' + acct.id, user);
    }
    return send(res, 200, { token: await newSession(user), user });
  }

  if (m === 'GET' && parts[0] === 'public' && parts.length === 2) {
    const doc = await store.get('doc:' + parts[1]);
    if (!doc || !doc.public) throw new HttpError(404, 'This page is not public');
    return send(res, 200, {
      id: doc.id, type: doc.type, title: doc.title, updatedAt: doc.updatedAt,
      owner: doc.owner, content: doc.content,
    });
  }

  if (m === 'GET' && parts[0] === 'invites' && parts.length === 2) {
    const inv = await store.get('invite:' + parts[1]);
    if (!inv || inv.used || Date.now() > inv.expires) throw new HttpError(404, 'This invite link is invalid or has expired');
    const doc = await store.get('doc:' + inv.docId);
    if (!doc) throw new HttpError(404, 'Document no longer exists');
    return send(res, 200, { docTitle: doc.title, type: doc.type, inviter: inv.by, inviteeName: inv.name });
  }

  const user = await authUser(req);

  if (m === 'GET' && p === '/me') return send(res, 200, { user });

  if (m === 'POST' && parts[0] === 'invites' && parts[2] === 'accept') {
    const key = 'invite:' + parts[1];
    const inv = await store.get(key);
    if (!inv || inv.used || Date.now() > inv.expires) throw new HttpError(404, 'This invite link is invalid or has expired');
    const doc = await store.get('doc:' + inv.docId);
    if (!doc) throw new HttpError(404, 'Document no longer exists');
    if (!isMember(doc, user)) {
      doc.collaborators.push({ id: user.id, name: user.name, email: user.email });
      await store.set('doc:' + doc.id, doc);
      const list = (await store.get('userdocs:' + user.id)) || [];
      if (!list.includes(doc.id)) list.push(doc.id);
      await store.set('userdocs:' + user.id, list);
    }
    inv.used = true;
    await store.set(key, inv);
    return send(res, 200, { id: doc.id, type: doc.type });
  }

  if (parts[0] !== 'docs') throw new HttpError(404, 'Not found');

  if (parts.length === 1 && m === 'GET') {
    const type = u.searchParams.get('type');
    const ids = (await store.get('userdocs:' + user.id)) || [];
    const docs = (await Promise.all(ids.map((id) => store.get('doc:' + id)))).filter((d) => d && isMember(d, user) && (!type || d.type === type));
    docs.sort((a, b) => b.updatedAt - a.updatedAt);
    return send(res, 200, {
      docs: docs.map((d) => ({ id: d.id, type: d.type, title: d.title, updatedAt: d.updatedAt, owner: d.owner, isOwner: d.ownerId === user.id, shared: d.ownerId !== user.id || d.collaborators.length > 0 })),
    });
  }

  if (parts.length === 1 && m === 'POST') {
    const b = await readBody(req);
    const type = b.type === 'opdf' ? 'opdf' : b.type === 'code' ? 'code' : b.type === 'otdf' ? 'otdf' : null;
    if (!type) throw new HttpError(400, 'type must be otdf, opdf or code');
    const now = Date.now();
    const defaults = { otdf: 'Untitled document', opdf: 'Untitled presentation', code: 'Untitled code' };
    const doc = {
      id: rid(10), type, title: str(b.title, 200).trim() || defaults[type],
      ownerId: user.id, owner: user.name, collaborators: [], content: newContent(type), rev: 1, createdAt: now, updatedAt: now,
    };
    await store.set('doc:' + doc.id, doc);
    const list = (await store.get('userdocs:' + user.id)) || [];
    list.push(doc.id);
    await store.set('userdocs:' + user.id, list);
    return send(res, 200, { doc: publicDoc(doc, user) });
  }

  const id = parts[1];
  if (!id) throw new HttpError(404, 'Not found');

  if (parts.length === 2 && m === 'GET') {
    const doc = await loadDoc(id, user);
    if (u.searchParams.get('since') === String(doc.rev)) return send(res, 200, { unchanged: true, rev: doc.rev });
    return send(res, 200, { doc: publicDoc(doc, user) });
  }

  if (parts.length === 2 && m === 'PUT') {
    const doc = await loadDoc(id, user);
    const b = await readBody(req);
    if (typeof b.title === 'string') doc.title = b.title.trim().slice(0, 200) || doc.title;
    if (doc.type === 'otdf' && typeof b.html === 'string') {
      if (b.html.length > MAX_HTML) throw new HttpError(413, 'Document too large');
      doc.content = { html: b.html };
    }
    if (doc.type === 'code' && typeof b.code === 'string') {
      if (b.code.length > MAX_CODE) throw new HttpError(413, 'Code file too large');
      doc.content = { code: b.code };
    }
    if (doc.type === 'opdf' && b.patch && typeof b.patch === 'object') {
      doc.content = applyDeckPatch(doc.content, b.patch);
    }
    if (typeof b.public === 'boolean') {
      if (b.public && doc.ownerId !== user.id) throw new HttpError(403, 'Only the owner can share this publicly');
      doc.public = b.public;
    }
    doc.rev += 1;
    doc.updatedAt = Date.now();
    await store.set('doc:' + doc.id, doc);
    return send(res, 200, { doc: publicDoc(doc, user) });
  }

  if (parts.length === 2 && m === 'DELETE') {
    const doc = await loadDoc(id, user);
    if (doc.ownerId !== user.id) throw new HttpError(403, 'Only the owner can delete this');
    for (const uid of [doc.ownerId, ...doc.collaborators.map((c) => c.id)]) {
      const list = ((await store.get('userdocs:' + uid)) || []).filter((x) => x !== doc.id);
      await store.set('userdocs:' + uid, list);
    }
    await store.del('doc:' + doc.id);
    return send(res, 200, { ok: true });
  }

  if (parts.length === 3 && parts[2] === 'sync' && m === 'POST') {
    const doc = await loadDoc(id, user);
    const b = await readBody(req);
    const people = await updatePresence(doc.id, user, b.typing);
    if (num(b.rev, -1, -1, Number.MAX_SAFE_INTEGER) === doc.rev) {
      return send(res, 200, { unchanged: true, rev: doc.rev, people });
    }
    return send(res, 200, { rev: doc.rev, people, doc: publicDoc(doc, user) });
  }

  if (parts.length === 3 && parts[2] === 'invite' && m === 'POST') {
    const doc = await loadDoc(id, user);
    const b = await readBody(req);
    const friendName = str(b.friendName, 80).trim();
    const friendEmail = str(b.friendEmail, 200).trim().toLowerCase();
    if (!friendName) throw new HttpError(400, "Your friend's name is required");
    if (!EMAIL_RE.test(friendEmail)) throw new HttpError(400, "A valid email for your friend is required");
    const token = rid(24);
    await store.set('invite:' + token, { docId: doc.id, email: friendEmail, name: friendName, by: user.name, used: false, expires: Date.now() + INVITE_TTL });
    const link = `${baseUrl(req)}/join?token=${token}`;
    let result;
    try {
      result = await sendInviteEmail({ toName: friendName, toEmail: friendEmail, fromName: user.name, docTitle: doc.title, docType: doc.type, link });
    } catch (e) {
      result = { sent: false, error: 'Could not reach the email service.' };
    }
    return send(res, 200, { emailSent: result.sent, error: result.error, link });
  }

  throw new HttpError(404, 'Not found');
}

async function handler(req, res) {
  try {
    await route(req, res);
  } catch (e) {
    if (e instanceof HttpError) return send(res, e.status, { error: e.message });
    console.error(e);
    send(res, 500, { error: 'Server error' });
  }
}

module.exports = handler;
