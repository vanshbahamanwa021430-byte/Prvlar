// 0.9.10: "Report AI answer" reaches the owner. The sanitised report (category, note, answer excerpt, question excerpt,
// kind, app version, random id; never an email or a whole document) is sent to the Prvlar proxy ('report' action),
// which appends it to the owner's Google Sheet and emails the owner. Reports are queued offline and retried; the
// local copy is always kept. The owner's Developer panel fetches all reports with 'listReports' (ID-token verified).
import { listReports, scrub } from '../ai/aireport.js';
const QKEY = 'prvlar-report-queue', SKEY = 'prvlar-report-sent', PKEY = 'prvlar-problem-reports';
const rd = (s, k) => { try { const v = JSON.parse(s.getItem(k) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const uid = () => (globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2));
export const queued = (store = localStorage) => rd(store, QKEY);
export const wasSent = (id, store = localStorage) => rd(store, SKEY).includes(id);
export const listProblemReports = (store = localStorage) => rd(store, PKEY);
export function enqueue(id, store = localStorage) { const q = queued(store); if (!q.includes(id)) q.push(id); store.setItem(QKEY, JSON.stringify(q.slice(-100))); }
export function enqueueProblemReport(rep, store = localStorage) {
  const now = new Date().toISOString();
  const entry = {
    id: String(rep?.id || ('pr-' + uid())).slice(0, 64),
    kind: rep?.kind === 'auto' || rep?.kind === 'crash' ? rep.kind : 'user',
    at: rep?.at || now,
    text: String(rep?.text || ''),
    error: rep?.error ? { message: String(rep.error.message || ''), stack: String(rep.error.stack || '') } : null,
    diag: rep?.diag || null,
    contact: rep?.contact ? String(rep.contact).slice(0, 120) : '',
    version: String(rep?.version || rep?.diag?.version || '').slice(0, 20),
    platform: String(rep?.platform || rep?.diag?.platform || '').slice(0, 20)
  };
  const all = rd(store, PKEY).filter(x => x.id !== entry.id);
  all.push(entry);
  store.setItem(PKEY, JSON.stringify(all.slice(-100)));
  enqueue(entry.id, store);
  return entry;
}
export function wirePayload(r) {
  return { id: String(r.id).slice(0, 64), category: r.category, kind: String(r.kind || '').slice(0, 20), version: String(r.version || '').slice(0, 20),
    note: scrub(String(r.note || '')).slice(0, 500), answer: scrub(String(r.answer || '')).slice(0, 1500), question: scrub(String(r.context || '')).slice(0, 300), at: r.at };
}
export function wireProblemPayload(r) {
  const out = {
    id: String(r.id).slice(0, 64),
    kind: String(r.kind || 'user').slice(0, 20),
    version: String(r.version || r.diag?.version || '').slice(0, 20),
    platform: String(r.platform || r.diag?.platform || '').slice(0, 20),
    text: scrub(String(r.text || '')).slice(0, 4000),
    at: r.at
  };
  if (r.error) out.error = { message: scrub(String(r.error.message || '')).slice(0, 500), stack: scrub(String(r.error.stack || '')).slice(0, 1500) };
  if (r.diag) out.diag = {
    version: String(r.diag.version || '').slice(0, 20),
    platform: String(r.diag.platform || '').slice(0, 20),
    screen: String(r.diag.screen || '').slice(0, 30),
    theme: String(r.diag.theme || '').slice(0, 30),
    online: r.diag.online,
    log: Array.isArray(r.diag.log) ? r.diag.log.slice(-15).map(x => scrub(String(x || '')).slice(0, 300)) : []
  };
  if (r.contact) out.contact = String(r.contact).slice(0, 120);
  return out;
}
// send(action, data) -> { status, body }. Returns { sent, left }.
export async function flushReports(send, store = localStorage) {
  const q = queued(store); if (!q.length) return { sent: 0, left: 0 };
  const aiAll = listReports(store), probAll = rd(store, PKEY), left = []; let sent = 0, stop = false;
  for (const id of q) {
    const ai = aiAll.find(x => x.id === id);
    const pr = ai ? null : probAll.find(x => x.id === id);
    if (!ai && !pr) continue;
    if (stop) { left.push(id); continue; }
    const res = await (ai ? send('report', wirePayload(ai)) : send('problemReport', wireProblemPayload(pr))).catch(() => ({ status: 0 }));
    if (res.status === 200) { sent++; const s = rd(store, SKEY); if (!s.includes(id)) s.push(id); store.setItem(SKEY, JSON.stringify(s.slice(-300))); }
    else if (res.status === 400 || res.status === 403) { /* refused for good (bad data / not eligible): keep locally only */ }
    else { left.push(id); stop = true; }   // offline, busy, 5xx or rate-limited: try again later, in order
  }
  store.setItem(QKEY, JSON.stringify(left)); return { sent, left: left.length };
}
// Retry with backoff: 30 s, 1, 2, 4 … up to 30 minutes; also when the device comes back online.
export function startRetry(send, { store = localStorage, onChange = () => {}, win = globalThis } = {}) {
  let delay = 30000, timer = null;
  const run = async () => { clearTimeout(timer); const r = await flushReports(send, store); if (r.sent) onChange(r); if (r.left) { timer = setTimeout(run, delay); delay = Math.min(delay * 2, 1800000); } else delay = 30000; return r; };
  win.addEventListener?.('online', run);
  return run;
}
export async function fetchOwnerReports(send) {
  const r = await send('listReports', {}, true);
  if (r.status !== 200) throw Error(r.body?.error?.message || 'Could not load reports (' + r.status + ').');
  const ai = Array.isArray(r.body?.reports) ? r.body.reports : [];
  const pr = Array.isArray(r.body?.problemReports) ? r.body.problemReports.map(x => ({ ...x, kind: x.kind === 'auto' || x.kind === 'crash' ? x.kind : 'problem', category: x.category || 'problem' })) : [];
  return [...ai, ...pr];
}

