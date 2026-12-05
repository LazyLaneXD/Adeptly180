'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const REST_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const REST_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

async function redis(cmd) {
  const r = await fetch(REST_URL, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + REST_TOKEN },
    body: JSON.stringify(cmd),
  });
  const j = await r.json();
  if (j.error) throw new Error('Storage error: ' + j.error);
  return j.result;
}

let mem = null;
function file() {
  return process.env.DATA_FILE || path.join(process.env.VERCEL ? os.tmpdir() : path.join(__dirname, '..', '.data'), 'adeptly180.json');
}
function load() {
  if (mem) return mem;
  try { mem = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { mem = {}; }
  return mem;
}
function persist() {
  if (process.env.DATA_FILE === ':memory:') return;
  try {
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(file(), JSON.stringify(mem));
  } catch { /* best effort */ }
}

async function get(key) {
  if (REST_URL && REST_TOKEN) {
    const v = await redis(['GET', key]);
    return v == null ? null : JSON.parse(v);
  }
  const v = load()[key];
  return v === undefined ? null : JSON.parse(JSON.stringify(v));
}

async function set(key, value) {
  if (REST_URL && REST_TOKEN) {
    await redis(['SET', key, JSON.stringify(value)]);
    return;
  }
  load()[key] = JSON.parse(JSON.stringify(value));
  persist();
}

async function del(key) {
  if (REST_URL && REST_TOKEN) { await redis(['DEL', key]); return; }
  delete load()[key];
  persist();
}

module.exports = { get, set, del };
