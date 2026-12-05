/* AdeptCode runner — executes user JavaScript inside a Web Worker and streams
   console output, results and errors back to the editor. */
'use strict';
(function () {
  var root = typeof self !== 'undefined' ? self : globalThis;

  function fmt(v) {
    if (typeof v === 'string') return v;
    if (v instanceof Error) return v.stack || String(v);
    if (v === undefined) return 'undefined';
    if (typeof v === 'function') return String(v);
    try {
      var s = JSON.stringify(v, function (k, x) {
        if (typeof x === 'bigint') return String(x) + 'n';
        if (x instanceof Error) return x.message;
        return x;
      }, 2);
      return s === undefined ? String(v) : s;
    } catch (e) { return String(v); }
  }

  function send(level, args) {
    root.postMessage({ kind: 'line', level: level, text: Array.prototype.map.call(args, fmt).join(' ') });
  }
  ['log', 'info', 'debug'].forEach(function (k) {
    root.console[k] = function () { send('log', arguments); };
  });
  root.console.warn = function () { send('warn', arguments); };
  root.console.error = function () { send('error', arguments); };
  if (root.addEventListener) {
    root.addEventListener('unhandledrejection', function (ev) {
      send('error', ['Unhandled promise rejection: ' + fmt(ev.reason)]);
    });
  }

  // User code runs wrapped in an async IIFE so top-level await works.
  var PRE = 'return (async function () {\n';
  var POST = '\n})();';

  // Browsers report error lines in the Function-generated source; probe once to
  // find the offset so reported lines can be translated back to real line numbers.
  var OFFSET = 0;
  var offReady = (function () {
    try {
      var probe = new Function(PRE + 'throw new Error("__m")' + POST);
      var p = probe();
      if (p && typeof p.catch === 'function') {
        return p.catch(function (e) {
          var m = /(?:<anonymous>|Function):(\d+):\d+/.exec(String((e && e.stack) || '')) || /:(\d+):\d+/.exec(String((e && e.stack) || ''));
          if (m) OFFSET = Math.max(0, parseInt(m[1], 10) - 1);
        });
      }
    } catch (e) { /* keep 0 */ }
    return Promise.resolve();
  })();

  function lineOf(e) {
    var s = String((e && e.stack) || '');
    var m = /(?:<anonymous>|Function):(\d+):\d+/.exec(s) || /:(\d+):\d+/.exec(s);
    return m ? Math.max(1, parseInt(m[1], 10) - OFFSET) : 0;
  }

  root.onmessage = async function (ev) {
    await offReady;
    var data = ev.data || {};
    var code = String(data.code || '');
    var t0 = Date.now();
    var fn;
    try {
      fn = new Function(PRE + code + POST);
    } catch (e) {
      var ln = lineOf(e);
      root.postMessage({ kind: 'syntax', text: String((e && e.message) || e), line: ln });
      root.postMessage({ kind: 'done', ms: Date.now() - t0 });
      return;
    }
    if (data.checkOnly) {
      root.postMessage({ kind: 'syntax-ok' });
      root.postMessage({ kind: 'done', ms: Date.now() - t0 });
      return;
    }
    try {
      var r = fn();
      if (r && typeof r.then === 'function') r = await r;
      if (r !== undefined) send('result', [r]);
    } catch (e) {
      var msg = e && e.message ? (e.name || 'Error') + ': ' + e.message : String(e);
      var ln2 = lineOf(e);
      if (ln2) msg += ' (line ' + ln2 + ')';
      send('error', [msg]);
    }
    root.postMessage({ kind: 'done', ms: Date.now() - t0 });
  };
})();
