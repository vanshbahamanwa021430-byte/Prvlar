// Isolated Smarty Code JavaScript sandbox worker (1.0 M0.2).
// Network, storage and messaging globals are wiped before executing student functions so student code
// remains air-gapped, and the main window Content-Security-Policy never needs broad 'unsafe-eval'.
for (const k of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'indexedDB', 'caches', 'BroadcastChannel']) {
  try { self[k] = undefined; } catch { /* read-only in some engines */ }
}
const out = [];
const fmt = a => a.map(x => typeof x === 'string' ? x : (() => { try { return JSON.stringify(x); } catch { return String(x); } })()).join(' ');
console.log = console.info = console.warn = console.error = (...a) => { if (out.length < 200) out.push(fmt(a)); };
onmessage = e => {
  const { code, fn, cases } = e.data;
  let f;
  try {
    f = new Function(code + '\n;return typeof ' + fn + ' === "function" ? ' + fn + ' : undefined;')();
  } catch (err) {
    postMessage({ compile: String((err && err.message) || err), out });
    return;
  }
  if (typeof f !== 'function') {
    postMessage({ compile: 'Could not find a function named ' + fn + '.', out });
    return;
  }
  const results = cases.map(args => {
    try {
      const v = f(...JSON.parse(JSON.stringify(args)));
      return { ok: true, value: v === undefined ? null : JSON.parse(JSON.stringify(v)) };
    } catch (err) {
      return { ok: false, error: (err && err.name ? err.name + ': ' : '') + ((err && err.message) || err) };
    }
  });
  postMessage({ results, out });
};
