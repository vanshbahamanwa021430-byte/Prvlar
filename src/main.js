import './core/migrate.js';   // must run first: moves old Knowledge Atlas settings to Prvlar keys
import './fonts.css';
import './style.css';
import { registerPlugin } from '@capacitor/core';
import { onOcrProgress, cancelOcr } from './study/ocr.js';
import { pdfText } from './study/documents.js';
import { preload as preloadVisuals } from './study/visuals.js';
import { EXTRA_KINDS, normalizeProfile, profileFromAnalysis, mostRepeated, estimateDifficulty } from './exams/examprofile.js';
import { getUrl } from './cloud/net.js';
import { BACKUP_PREFS, db, getSetting, setSetting, requestPersistence, saveProfile, getProfiles } from './core/storage.js';
import { analysePapers, setFreeProxy, setIdTokenSource, setEligibilitySource, proxyAction, reportsConfigured, discoverRuntimeConfig, SERVER_PRESETS } from './ai/ai.js';
import { icon } from './core/icons.js';
import { isNative, isElectron, platform, uuid } from './core/platform.js';
import { migrateRoles099, isOwnerEmail, installLogCapture } from './cloud/devlog.js';
import { getIdToken, account, startAutoSync, onSyncStatus, driveClient } from './cloud/cloud.js';
import { setUpdateRepo } from './cloud/update.js';
import { ownerPackController, webSecureStore, nativeSecureStore, memoryStore, OWNER_PACK_NAME, LEGACY_OWNER_PACK_NAME } from './cloud/ownerpack.js';
import { music, onMusicChange } from './study/music.js';
import { startRetry as repStartRetry } from './cloud/reportsync.js';
import { isAdult } from './cloud/age.js';
import { permission, exactAlarm } from './study/notify.js';
import { record as crashRecord } from './cloud/crashlog.js';
import { PUBLIC_REPORT_EMAIL } from './cloud/report.js';
import {
  VERSION, LITE, VIEWS, ED, PUBLIC_TEAM, STK, state, runtime, ui,
  esc, plural, fmtDate, readJSON, writeJSON, aiAvailable, aiConfig, requireAi, aiName,
  deviceId, run, applyTheme, applyReading, applyUiSize, applyGlassBg, restoreDraft,
  preloadBootFonts, refresh, reloadAll, refreshOwner, render
} from './ui/context.js';
import { setupDrawerAndSwipe } from './ui/shell.js';
import { paperFromText, labPapersForAI, labFigures, papersHTML, mergeRepeated, saveProfileAndUse, updateTimer } from './ui/views/test.js';
import { tickFocus, tickReading, initReadingTracker, rescheduleReminders } from './ui/views/tools.js';
import { SERVER_HELP, autoCheckUpdate } from './ui/views/more.js';
import { actions, bindEvents } from './ui/actions.js';

try { migrateRoles099(); } catch { /* storage unavailable */ }
installLogCapture();

// Reaching this line means the device's browser engine could run the app (see public/compat.js).
window.__atlasBooted = true;
if (LITE) document.documentElement.classList.add('lite');

onOcrProgress(p => {
  let el = document.getElementById('ocr-bar');
  if (!p) { el?.remove(); return; }
  if (!el) {
    el = document.createElement('div');
    el.id = 'ocr-bar';
    el.className = 'ocr-bar';
    el.setAttribute('role', 'status');
    el.innerHTML = '<div class="ocr-txt"></div><div class="ocr-track"><i></i></div><button class="btn outline sm" type="button">Stop</button>';
    el.querySelector('button').onclick = () => cancelOcr();
    document.body.appendChild(el);
  }
  const pct = p.page ? Math.round(100 * ((p.page - 1) + (p.pagePct || 0)) / p.pages) : 0;
  el.querySelector('.ocr-txt').textContent = p.page ? `Reading scanned pages (OCR) · page ${p.page} of ${p.pages}${p.capped ? ' (first ' + p.pages + ' only)' : ''} · ${String(p.name).slice(0, 40)}` : 'Preparing the text scanner (works offline)…';
  el.querySelector('i').style.width = pct + '%';
});

Object.defineProperty(music, 'follow', { get: () => state.focusPrefs?.musicFollow !== false, set() {} });
music.keepPlaying = () => state.focusRun.running && state.focusRun.phase === 'focus';
onMusicChange(() => { if (state.view === 'focus') render(); });

import('./core/keyboard.js').then(async ({ setupKeyboard }) => {
  let native = null;
  if (isNative()) { try { const { Keyboard } = await import('@capacitor/keyboard'); native = { addListener: (ev, f) => Keyboard.addListener(ev, f) }; } catch { /* plugin missing */ } }
  setupKeyboard({ native });
}).catch(() => {});

initReadingTracker();
setupDrawerAndSwipe();
bindEvents();

applyTheme();
applyReading();
applyUiSize();
{
  const pv = () => preloadVisuals().then(() => { if (['chat', 'smarty'].includes(state.view)) render(); }).catch(() => {});
  if (['chat', 'smarty'].includes(state.view)) pv();
  else (globalThis.requestIdleCallback || (f => setTimeout(f, 1200)))(pv, { timeout: 4000 });
}
requestPersistence();

discoverRuntimeConfig().then(c => {
  if (c?.freeProxy && setFreeProxy(c.freeProxy, c.freeToken)) {
    const v = readJSON('prvlar-ai', {});
    if (!v.mode && !state.key.trim() && state.ai.mode !== 'prvlar') { state.ai = { mode: 'prvlar', url: '', model: '', vision: true }; render(); }
  }
  if (reportsConfigured()) ui.repRetry?.().catch(() => {});
}).catch(() => {});
autoCheckUpdate();

/* ---------- Owner pack (encrypted owner-only content, kept in the owner's Drive) ---------- */
const undoable = (apply, revert) => { apply(); return revert; };
const legacyAware = (store, legacy = store) => {
  const oldKey = k => k.replace(/^prvlar-/, 'ka-');
  return { ...store, async get(k) { const v = await store.get(k); if (v != null) return v; for (const [st, key] of [[store, oldKey(k)], [legacy, k], [legacy, oldKey(k)]]) { if (st === store && key === k) continue; const o = await st.get(key).catch(() => null); if (o != null) { await store.set(k, o).catch(() => {}); return o; } } return null; } };
};
const packCtx = {
  state, render: () => render(), esc, icon, plural, fmtDate, readJSON, writeJSON, getSetting, setSetting, getUrl, pdfText, analysePapers, profileFromAnalysis,
  estimateDifficulty, mostRepeated, mergeRepeated, labFigures, saveProfile, getProfiles, saveProfileAndUse, aiAvailable, aiConfig, requireAi, aiName,
  uuid, run, paperFromText, labPapersForAI, papersHTML, normalizeProfile,
  builtin: () => runtime.BUILTIN,
  extendHooks: h => { const before = { ...ED }; Object.assign(ED, h); return () => { for (const k of Object.keys(ED)) delete ED[k]; Object.assign(ED, before); }; },
  addActions: a => { const keys = Object.keys(a).filter(k => !(k in actions)); keys.forEach(k => { actions[k] = a[k]; }); return () => keys.forEach(k => delete actions[k]); },
  addKinds: ks => undoable(() => EXTRA_KINDS.push(...ks), () => ks.forEach(k => { const i = EXTRA_KINDS.indexOf(k); if (i >= 0) EXTRA_KINDS.splice(i, 1); })),
  addBackupPrefs: ks => { const add = ks.filter(k => !BACKUP_PREFS.includes(k)); BACKUP_PREFS.push(...add); return () => add.forEach(k => BACKUP_PREFS.splice(BACKUP_PREFS.indexOf(k), 1)); },
  addExams: list => { const ps = list.map(normalizeProfile), ids = new Set(ps.map(p => p.id)); runtime.BUILTIN = [...runtime.BUILTIN.filter(p => !ids.has(p.id)), ...ps]; return () => { runtime.BUILTIN = runtime.BUILTIN.filter(p => !ids.has(p.id)); }; },
  addServerPreset: (key, preset, help) => { SERVER_PRESETS[key] = { label: preset.label, url: preset.url, model: preset.model, brand: preset.brand }; SERVER_HELP[key] = help; return () => { delete SERVER_PRESETS[key]; delete SERVER_HELP[key]; }; },
  setReportConfig: c => { const old = [runtime.REPORT_EMAIL, runtime.REPORT_CSV]; runtime.REPORT_EMAIL = String(c?.email || '') || PUBLIC_REPORT_EMAIL; runtime.REPORT_CSV = /^https:\/\//.test(c?.csv || '') ? c.csv : ''; return () => { [runtime.REPORT_EMAIL, runtime.REPORT_CSV] = old; }; },
  setAiKeys: k => {
    const g = String(k?.gemini || ''), q = String(k?.groq || ''), u = String(k?.url || ''), uk = String(k?.urlKey || '');
    const before = { key: state.key, gemini: state.fb.gemini, groq: state.fb.groq, url: state.fb.url, fbKey: state.fb.key, on: state.fb.on };
    if (g && !state.key.trim()) state.key = g; if (g && !state.fb.gemini.trim()) state.fb.gemini = g; if (q && !state.fb.groq.trim()) state.fb.groq = q;
    if (u && !state.fb.url.trim()) { state.fb.url = u; if (uk) state.fb.key = uk; }
    if (g || q) state.fb.on = true;
    runtime.PACK_KEYS = new Set([g, q, u, uk].filter(Boolean)); render();
    return () => { if (state.key === g) state.key = before.key; if (state.fb.gemini === g) state.fb.gemini = before.gemini; if (state.fb.groq === q) state.fb.groq = before.groq; if (u && state.fb.url === u) { state.fb.url = before.url; state.fb.key = before.fbKey; } state.fb.on = before.on; runtime.PACK_KEYS = new Set(); };
  },
  setAiDefaults: (ai, fbOn) => {
    const old = [runtime.DEFAULT_AI, runtime.DEFAULT_FB_ON]; runtime.DEFAULT_AI = { ...runtime.DEFAULT_AI, ...ai }; runtime.DEFAULT_FB_ON = !!fbOn;
    if (localStorage.getItem('prvlar-ai') === null) state.ai = { ...runtime.DEFAULT_AI };
    const fb = readJSON('prvlar-fallback', {}) || {}; if (fb.on === undefined) state.fb.on = runtime.DEFAULT_FB_ON;
    return () => { [runtime.DEFAULT_AI, runtime.DEFAULT_FB_ON] = old; if (localStorage.getItem('prvlar-ai') === null) state.ai = { ...runtime.DEFAULT_AI }; if ((readJSON('prvlar-fallback', {}) || {}).on === undefined) state.fb.on = runtime.DEFAULT_FB_ON; };
  },
  setTeam: t => { runtime.TEAM = t; return () => { runtime.TEAM = PUBLIC_TEAM; }; },
  setUpdateRepo: r => { setUpdateRepo(r); return () => setUpdateRepo(''); },
  setGlassPhoto: url => { runtime.PACK_GLASS = url; applyGlassBg(); return () => { runtime.PACK_GLASS = ''; applyGlassBg(); }; },
  setStickers: st => { const old = { ...STK }; Object.assign(STK, st); return () => Object.assign(STK, old); },
  onBootNow: () => { if (runtime.booted) ED.onBoot(); }
};

const AtlasSecure = registerPlugin('AtlasSecure');
const packCache = { get: () => getSetting('ownerPack').catch(() => null), set: v => setSetting('ownerPack', v), del: () => db.settings.delete('ownerPack').catch(() => {}) };
const ownerPack = ownerPackController({
  ctx: packCtx, cache: packCache, isOwner: e => isOwnerEmail(e),
  secure: platform() === 'android' ? legacyAware(nativeSecureStore(AtlasSecure)) : globalThis.indexedDB ? legacyAware(webSecureStore(), webSecureStore('ka-secure')) : memoryStore(),
  remote: {
    download: async () => { const d = await driveClient(false); const [f] = await d.list(OWNER_PACK_NAME); if (f) return d.read(f.id); const [old] = await d.list(LEGACY_OWNER_PACK_NAME).catch(() => []); return old ? d.read(old.id) : null; },
    upload: async env => { const d = await driveClient(true); const [f] = await d.list(OWNER_PACK_NAME); return f ? d.update(f.id, env) : d.create(OWNER_PACK_NAME, env); }
  }
});
ui.ownerPack = ownerPack;
ui.syncOwnerPack = async opts => { const a = account(); const r = await ownerPack.sync(a?.email || '', opts).catch(e => ({ ok: false, error: e.message })); state.packStatus = ownerPack.status(); render(); return r; };

setIdTokenSource(getIdToken);
setEligibilitySource(() => isAdult());
const repSend = (a, d, tok) => proxyAction(a, 'device-' + deviceId(), d, { withToken: !!tok });
const repRetry = repStartRetry(repSend);
ui.repSend = repSend;
ui.repRetry = repRetry;
setTimeout(() => repRetry().catch(() => {}), 5000);

const ownerReady = account() ? (startAutoSync(), refreshOwner().catch(() => {})) : Promise.resolve();
onSyncStatus(st => { if (st.changed) reloadAll().catch(() => {}); else if (state.view === 'settings' && !state.busy) render(); });
setInterval(updateTimer, 1000);
setInterval(() => { try { tickFocus(); tickReading(); } catch (e) { console.error(e); } }, 1000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { tickFocus(); exactAlarm().then(x => { if (x !== state.exactPerm) { state.exactPerm = x; if (state.view === 'planner') render(); } }); }
});

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost') && !isNative() && !isElectron()) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}

{
  const fromHash = location.hash.slice(1);
  state.view = VIEWS.includes(fromHash) && fromHash !== 'section' ? fromHash : 'home';
}

function appReady() { try { performance.mark('prvlar-ready'); } catch { /* old browsers */ } globalThis.__prvlarReady?.(); }

refresh({ deferRender: true }).then(async () => {
  if (restoreDraft()) state.view = 'test';
  try { history.replaceState(null, '', '#' + state.view); } catch { /* file:// or sandboxed */ }
  Promise.allSettled([permission(), exactAlarm()]).then(([v, x]) => { state.notifPerm = v.value ?? 'denied'; state.exactPerm = x.value ?? 'unsupported'; if (state.view === 'planner') render(); });
  runtime.booted = true;
  ED.onBoot();
  rescheduleReminders().catch(() => {});
  await Promise.race([Promise.all([preloadBootFonts(), ownerReady]), new Promise(r => setTimeout(r, 900))]);
  render();
  appReady();
  if (!LITE) (globalThis.requestIdleCallback || (f => setTimeout(f, 1500)))(() => { import('./code/editor.js').catch(() => {}); import('pdfjs-dist/legacy/build/pdf.mjs').catch(() => {}); }, { timeout: 8000 });
}).catch(e => { appReady(); state.error = e?.message || String(e); render(); });

window.addEventListener('error', e => { try { crashRecord(e.error || e.message, { view: state.view, version: VERSION }); } catch { /* never crash the crash log */ } });
window.addEventListener('unhandledrejection', e => { try { crashRecord(e.reason, { view: state.view, version: VERSION }); } catch { /* ignore */ } });
