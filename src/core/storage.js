import Dexie from 'dexie';
import { normalizePrefs } from './migrate.js';

// 0.9.8: the database is named for Prvlar; data from the old Knowledge Atlas database is copied over once (old one kept).
export const DB_NAME = 'prvlar-personal-v2', LEGACY_DB_NAME = 'knowledge-atlas-personal-v2';
export const db = new Dexie(DB_NAME);
db.version(1).stores({ documents: 'id,created', attempts: 'id,documentId,submittedAt', settings: 'key' });
// 0.7: flashcards (spaced repetition), study sessions (minutes per document and day), planner items (exams and to-dos)
// and daily activity counters. Only new tables are added, so existing documents, results and settings stay as they are.
db.version(2).stores({
  documents: 'id,created', attempts: 'id,documentId,submittedAt', settings: 'key',
  cards: 'id,documentId,due', sessions: 'id,documentId,day', plans: 'id,kind,date', days: 'day'
});
// 0.9: exam profiles made on this device (Custom exam and End Sem). Built-in profiles ship with the app.
db.version(3).stores({
  documents: 'id,created', attempts: 'id,documentId,submittedAt', settings: 'key',
  cards: 'id,documentId,due', sessions: 'id,documentId,day', plans: 'id,kind,date', days: 'day', profiles: 'id,kind'
});
// 0.9.5: Smarty learner memory (one trace per tutor chat, practice round or test).
db.version(4).stores({
  documents: 'id,created', attempts: 'id,documentId,submittedAt', settings: 'key',
  cards: 'id,documentId,due', sessions: 'id,documentId,day', plans: 'id,kind,date', days: 'day', profiles: 'id,kind', traces: 'id,kind,at'
});
// 0.9.5: binary blobs (original PDFs for page pictures).
db.version(5).stores({
  documents: 'id,created', attempts: 'id,documentId,submittedAt', settings: 'key',
  cards: 'id,documentId,due', sessions: 'id,documentId,day', plans: 'id,kind,date', days: 'day', profiles: 'id,kind', traces: 'id,kind,at', blobs: 'id'
});
// 0.9.5: deletions remembered for cloud sync (tombstones), so a delete on one device removes it on the others.
db.version(6).stores({
  documents: 'id,created', attempts: 'id,documentId,submittedAt', settings: 'key',
  cards: 'id,documentId,due', sessions: 'id,documentId,day', plans: 'id,kind,date', days: 'day', profiles: 'id,kind', traces: 'id,kind,at', blobs: 'id', tombs: 'id,t'
});
// 0.10.0: block-based Study Notes (text, handwriting ink, scanned documents).
db.version(7).stores({
  documents: 'id,created', attempts: 'id,documentId,submittedAt', settings: 'key',
  cards: 'id,documentId,due', sessions: 'id,documentId,day', plans: 'id,kind,date', days: 'day', profiles: 'id,kind', traces: 'id,kind,at', blobs: 'id', tombs: 'id,t',
  studynotes: 'id,subjectTag,documentId,updatedAt'
});
// Every change is stamped with _u (last-writer-wins merge); every delete leaves a tombstone. Sync applies its own
// changes with SYNC_APPLY set, so they keep the remote stamp.
export const SYNCED = ['documents', 'attempts', 'settings', 'cards', 'sessions', 'plans', 'days', 'profiles', 'traces', 'studynotes'];
export const syncFlags = { applying: false, onChange: null };
const KEY = { settings: 'key', days: 'day' };
for (const t of SYNCED) {
  const tb = db.table(t);
  tb.hook('creating', function (pk, obj) { if (!syncFlags.applying) { obj._u = Date.now(); this.onsuccess = () => syncFlags.onChange?.(t); } });
  tb.hook('updating', function (mods) { if (!syncFlags.applying) { this.onsuccess = () => syncFlags.onChange?.(t); return { _u: Date.now() }; } });
  tb.hook('deleting', function (pk, _obj, tx) {
    if (!syncFlags.applying && !tx?._manualTombs) {
      const at = Date.now();
      this.onsuccess = () => {
        Dexie.ignoreTransaction(() => db.tombs.put({ id: `${t}:${pk}`, t, k: String(pk), at }))
          .then(() => syncFlags.onChange?.(t), () => syncFlags.onChange?.(t));
      };
    }
  });
}
export async function syncLocalTables() {
  const tables = {}, tombs = await db.tombs.toArray();
  for (const t of SYNCED) tables[t] = { rows: await db.table(t).toArray(), tombs: Object.fromEntries(tombs.filter(x => x.t === t).map(x => [x.k, x.at])) };
  return tables;
}
export async function applySyncDiff(put, del, tombs) {
  syncFlags.applying = true;
  try {
    await db.transaction('rw', [...SYNCED.map(t => db.table(t)), db.tombs], async () => {
      for (const t of SYNCED) { if (put[t]?.length) await db.table(t).bulkPut(put[t]); if (del[t]?.length) await db.table(t).bulkDelete(del[t].map(k => KEY[t] === 'day' || KEY[t] === 'key' ? k : k)); }
      for (const t of SYNCED) for (const [k, at] of Object.entries(tombs[t] || {})) await db.tombs.put({ id: `${t}:${k}`, t, k, at });
    });
  } finally { syncFlags.applying = false; }
}
export const listBlobIds = async () => (await db.blobs.toCollection().primaryKeys()).map(String);
export const SECRET_PREFS = ['prvlar-key', 'prvlar-ai', 'prvlar-runner'];
export { readPref };
export const saveBlob = (id, data) => db.blobs.put({ id, data });
export const getBlob = async id => (await db.blobs.get(id))?.data;
export const deleteBlob = id => db.blobs.delete(id);
export const EXTRA_TABLES = ['cards', 'sessions', 'plans', 'days', 'profiles', 'traces'];
export const getTraces = () => db.traces.toArray();
export const saveTrace = t => db.traces.put(t);
export const clearTraces = () => db.traces.clear();
export const getProfiles = () => db.profiles.toArray();
export const saveProfile = p => db.profiles.put(p);
export const deleteProfile = id => db.profiles.delete(id);
// Small preferences kept in localStorage that belong in a backup (never the AI key).
export const BACKUP_PREFS = [   // the owner pack may push its own keys
 'prvlar-theme', 'prvlar-roles', 'prvlar-goals', 'prvlar-focus', 'prvlar-reading', 'prvlar-remind', 'prvlar-autocards', 'prvlar-exam-pick', 'prvlar-uni-me', 'prvlar-name', 'prvlar-uisize', 'prvlar-stream', 'prvlar-code', 'prvlar-docs-only', 'prvlar-onboarded', 'prvlar-owners', 'prvlar-flags', 'prvlar-skills', 'prvlar-smweb', 'prvlar-report-auto',
];

// Ask the browser not to evict our data under storage pressure (important on Android).
const MIGRATED = 'prvlar-db-migrated';
db.on('ready', async () => {
  const ls = globalThis.localStorage;
  try { if (!ls || ls.getItem(MIGRATED)) return; if (!(await Dexie.exists(LEGACY_DB_NAME))) { ls.setItem(MIGRATED, '1'); return; }
    // Read the old database first, then copy in ONE transaction that only adds rows Prvlar does not have yet, so a
    // retry after a failure can never overwrite anything edited in Prvlar since (0.9.8 review M2).
    const old = new Dexie(LEGACY_DB_NAME); await old.open();
    const data = [];
    try { for (const t of old.tables) if (db.tables.some(x => x.name === t.name)) data.push([t.name, await t.toArray()]); } finally { old.close(); }
    const n = await copyMissing(db, data);
    ls.setItem(MIGRATED, JSON.stringify({ rows: n, at: Date.now() })); ls.removeItem(MIGRATE_FAILS);
  } catch (e) {
    console.warn('Could not copy data from the old database', e);
    try { const f = Number(ls.getItem(MIGRATE_FAILS) || 0) + 1; ls.setItem(MIGRATE_FAILS, String(f)); if (f >= 3) ls.setItem(MIGRATED, JSON.stringify({ failed: true, error: String(e?.message || e).slice(0, 200), at: Date.now() })); } catch { /* storage full */ }
  }
});
const MIGRATE_FAILS = 'prvlar-db-migrate-fails';
// Adds the rows whose primary key is missing in `target`, all tables in one read-write transaction (all or nothing).
export async function copyMissing(target, data) {
  const names = data.filter(([, rows]) => rows.length).map(([t]) => t);
  if (!names.length) return 0;
  let n = 0;
  await target.transaction('rw', names.map(t => target.table(t)), async () => {
    for (const [name, rows] of data) {
      if (!rows.length) continue;
      const tbl = target.table(name), pk = tbl.schema.primKey.keyPath;
      const keys = rows.map(r => Array.isArray(pk) ? pk.map(k => r[k]) : r[pk]);
      const have = await tbl.bulkGet(keys);
      const add = rows.filter((_, i) => have[i] === undefined);
      if (add.length) { await tbl.bulkAdd(add); n += add.length; }
    }
  });
  return n;
}
export async function requestPersistence() { try { return await navigator.storage?.persist?.(); } catch { return false; } }

export async function saveDocument(doc) { await db.documents.put(doc); }
export async function getDocuments() { return db.documents.orderBy('created').reverse().toArray(); }
export async function deleteDocumentData(id) {
  if (!id) return;
  const docId = String(id);
  await db.transaction('rw', [db.documents, db.cards, db.settings, db.blobs, db.tombs], async tx => {
    if (tx) tx._manualTombs = true;
    const cardIds = (await db.cards.where('documentId').equals(docId).primaryKeys()).map(String);
    const explainKeys = await db.settings.where('key').startsWith('explain::' + docId).primaryKeys();
    const askKeys = await db.settings.where('key').startsWith('ask::' + docId).primaryKeys();
    const chatKey = 'chat::' + docId;
    const hasChat = (await db.settings.get(chatKey)) !== undefined;
    const settingKeys = [...new Set([...explainKeys, ...askKeys, ...(hasChat ? [chatKey] : [])].map(String))];
    await db.documents.delete(docId);
    if (cardIds.length) await db.cards.bulkDelete(cardIds);
    if (settingKeys.length) await db.settings.bulkDelete(settingKeys);
    await db.blobs.delete('pdf:' + docId);
    const at = Date.now();
    await db.tombs.bulkPut([
      { id: `documents:${docId}`, t: 'documents', k: docId, at },
      ...cardIds.map(k => ({ id: `cards:${k}`, t: 'cards', k, at })),
      ...settingKeys.map(k => ({ id: `settings:${k}`, t: 'settings', k, at }))
    ]);
  });
  syncFlags.onChange?.('documents');
}
export async function saveAttempt(attempt) { await db.attempts.put(attempt); }
// All attempts (newest first), or only those of one document.
export async function getAttempts(documentId) {
  const rows = documentId ? await db.attempts.where('documentId').equals(documentId).toArray() : await db.attempts.toArray();
  return rows.sort((a, b) => b.submittedAt - a.submittedAt);
}
export async function getSetting(key) { return (await db.settings.get(key))?.value; }
export async function setSetting(key, value) { await db.settings.put({ key, value }); }

/* ---------- flashcards, sessions, planner, daily counters ---------- */
export const getCards = () => db.cards.toArray();
export const saveCards = cards => db.cards.bulkPut(cards);
export const deleteCard = id => db.cards.delete(id);
export const getSessions = () => db.sessions.toArray();
export const saveSession = s => db.sessions.put(s);
export const getPlans = () => db.plans.toArray();
export const savePlan = p => db.plans.put(p);
export const deletePlan = id => db.plans.delete(id);
export const getDays = () => db.days.toArray();
// Adds to today's counters, e.g. bumpDay('2026-10-29', { reviews: 1, correct: 1 }).
export async function bumpDay(day, add) {
  await db.transaction('rw', db.days, async () => {
    const row = (await db.days.get(day)) || { day };
    for (const [k, v] of Object.entries(add)) row[k] = (row[k] || 0) + v;
    await db.days.put(row);
  });
}

export const getStudyNotes = () => db.studynotes.orderBy('updatedAt').reverse().toArray();
export const saveStudyNote = note => db.studynotes.put({ ...note, updatedAt: note.updatedAt || Date.now() });
export async function deleteStudyNote(id) {
  if (!id) return;
  const noteId = String(id);
  await db.transaction('rw', [db.studynotes, db.blobs, db.tombs], async tx => {
    if (tx) tx._manualTombs = true;
    const note = await db.studynotes.get(noteId);
    const blobIds = new Set();
    if (note && Array.isArray(note.blocks)) {
      for (const b of note.blocks) {
        if (!b || b.type !== 'scannedDoc') continue;
        if (typeof b.pdfBlobId === 'string' && b.pdfBlobId.startsWith('scan-pdf:')) blobIds.add(b.pdfBlobId);
        if (Array.isArray(b.pages)) {
          for (const p of b.pages) {
            if (typeof p?.imgBlobId === 'string' && p.imgBlobId.startsWith('scan-img:')) blobIds.add(p.imgBlobId);
          }
        }
      }
    }
    await db.studynotes.delete(noteId);
    if (blobIds.size) await db.blobs.bulkDelete([...blobIds]);
    await db.tombs.put({ id: `studynotes:${noteId}`, t: 'studynotes', k: noteId, at: Date.now() });
  });
  syncFlags.onChange?.('studynotes');
}

const readLocal = k => { try { return JSON.parse(localStorage.getItem(k) || '{}'); } catch { return {}; } };
const readPref = k => { try { const v = localStorage.getItem(k); return v === null ? undefined : JSON.parse(v); } catch { return undefined; } };

// Backup format 3 adds exam profiles; format 2 added flashcards, study sessions, planner items, daily counters and preferences.
// Format 1 backups (0.6 and earlier) still restore: the new parts are simply absent.
export async function exportAll() {
  const prefs = {};
  for (const k of BACKUP_PREFS) { const v = readPref(k); if (v !== undefined) prefs[k] = v; }
  return {
    format: 'prvlar-backup', version: 3, exported: Date.now(),
    documents: await db.documents.toArray(), attempts: await db.attempts.toArray(), settings: (await db.settings.toArray())
      .filter(s => !/^(pack-|ownerPack)/.test(s.key)),   // owner-pack data is re-downloadable, large and private
    notes: readLocal('prvlar-notes'), visited: readLocal('prvlar-visited'),
    cards: await db.cards.toArray(), sessions: await db.sessions.toArray(), plans: await db.plans.toArray(), days: await db.days.toArray(), profiles: await db.profiles.toArray(),
    studynotes: await db.studynotes.toArray(), prefs
  };
}

export async function importAll(data) {
  if (!data || !['prvlar-backup', 'knowledge-atlas-backup'].includes(data.format) || !Array.isArray(data.documents)) throw Error('This is not a Prvlar backup file.');
  const list = k => (Array.isArray(data[k]) ? data[k] : []);
  await db.transaction('rw', [db.documents, db.attempts, db.settings, db.cards, db.sessions, db.plans, db.days, db.profiles, db.studynotes], async () => {
    await db.documents.bulkPut(data.documents.filter(d => d && d.id && Array.isArray(d.sections)));
    await db.attempts.bulkPut(list('attempts').filter(a => a && a.id));
    await db.settings.bulkPut(list('settings').filter(s => s && s.key));
    await db.cards.bulkPut(list('cards').filter(c => c && c.id && c.front && c.back));
    await db.sessions.bulkPut(list('sessions').filter(s => s && s.id && s.day));
    await db.plans.bulkPut(list('plans').filter(p => p && p.id && p.kind));
    await db.profiles.bulkPut(list('profiles').filter(p => p && p.id && p.schema === 'prvlar-exam-profile' && p.pattern));
    await db.studynotes.bulkPut(list('studynotes').filter(n => n && n.id && Array.isArray(n.blocks)));
    // Daily counters: keep the larger value of each counter, so restoring twice doesn't double them.
    for (const d of list('days').filter(d => d && d.day)) {
      const have = (await db.days.get(d.day)) || { day: d.day };
      for (const [k, v] of Object.entries(d)) if (k !== 'day' && typeof v === 'number') have[k] = Math.max(have[k] || 0, v);
      await db.days.put(have);
    }
  });
  localStorage.setItem('prvlar-notes', JSON.stringify({ ...readLocal('prvlar-notes'), ...(data.notes || {}) }));
  // Sections already studied: merge both lists per document.
  const visited = readLocal('prvlar-visited');
  for (const [id, list] of Object.entries(data.visited || {})) if (Array.isArray(list)) visited[id] = [...new Set([...(visited[id] || []), ...list])];
  localStorage.setItem('prvlar-visited', JSON.stringify(visited));
  if (data.prefs && typeof data.prefs === 'object') data.prefs = normalizePrefs(data.prefs, BACKUP_PREFS);
  if (data.prefs && typeof data.prefs === 'object') for (const k of BACKUP_PREFS) if (k in data.prefs) localStorage.setItem(k, JSON.stringify(data.prefs[k]));
}

// 0.9.10: Settings › Data › "Delete all data" (works signed out). Empties every table and the app's local storage.
export async function wipeDevice(store = globalThis.localStorage, session = globalThis.sessionStorage) {
  await Promise.all(db.tables.map(t => t.clear()));
  try { store?.clear(); } catch { /* blocked */ }
  try { session?.clear(); } catch { /* blocked */ }
}
