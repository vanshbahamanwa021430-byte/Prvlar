import NOTICES from '../../../THIRD_PARTY_NOTICES.md?raw';
import { GROUPS } from '../../core/nav.js';
import { db, saveDocument, getDocuments, getTraces } from '../../core/storage.js';
import { providerFor, SERVER_PRESETS, reportsConfigured } from '../../ai/ai.js';
import { privacyHTML, termsHTML } from '../../core/legal.js';
import { androidInstallListHTML } from '../../core/install-android.js';
import { checkForUpdate, AUTO_INTERVAL, UPDATE_REPO } from '../../cloud/update.js';
import { ROLES, roleList, CODEV_TABS, BETA_FLAGS, OWNER_HASHES, addedOwners, maskSecrets, logs, requests, perf, crashes, FLAGS, flags } from '../../cloud/devlog.js';
import { account, syncStatus, syncPrefs, hasPassphrase, preloadGis, cloudAvailable } from '../../cloud/cloud.js';
import { isAdult, confirmedOn } from '../../cloud/age.js';
import { STATUSES as REP_STATUS, listReports } from '../../ai/aireport.js';
import { wasSent as repWasSent, enqueueProblemReport as repEnqueueProblem } from '../../cloud/reportsync.js';
import { crashEnabled, reports as crashReports } from '../../cloud/crashlog.js';
import { PUBLIC_REPORT_EMAIL, PUBLIC_REPORT_REPO, buildReport, allowReport } from '../../cloud/report.js';
import { speechSupported } from '../../study/speech.js';
import { isNative, isElectron, platform } from '../../core/platform.js';
import { pctOf } from '../../study/progress.js';
import { icon } from '../../core/icons.js';
import {
  VERSION, BUILD_ID, state, runtime, ui, ED, STREAMS, SELF_HOSTED,
  esc, logo, backHead, packMark, userName, userStream, uiSizeSeg,
  usingServer, preset, autoCards, fmtBytes, fmtDate, fmtDateTime,
  plural, readJSON, writeJSON, canDo, ownerBadge, render, toast
} from '../context.js';
import { keyHelpHTML } from '../modals.js';
import { hubList } from './home.js';
import { attemptRow } from './test.js';
import { runnerCfg } from './code.js';
import { recordTrace } from './smarty.js';

export const SERVER_HELP = {
  litertlm: 'Runs a free open model on your own PC, offline and free, so no key is needed. On the PC run <code>litert-lm serve --host 0.0.0.0</code> (see the README). Use <code>gpu</code> instead of <code>cpu</code> in the model if your PC has a supported graphics card.',
  omniroute: 'Start the router and connect your free provider keys in its dashboard. Paste the server’s own API key below. Avoid routing paid subscriptions through it.',
  custom: 'Any server that speaks the standard chat-completions format (/v1/chat/completions) works, on your PC or your network. Add its key if it needs one, then tap Fetch models or keep “auto”.'
};

const FB_NAME = { gemini: 'Google AI key (AIza…)', groq: 'Fast AI key (gsk_…)', custom: 'Custom endpoint' };
const DEV_TABS = [['pack', 'Owner pack'], ['errors', 'Errors'], ['info', 'Build'], ['logs', 'Logs'], ['ai', 'AI requests'], ['db', 'Database'], ['flags', 'Flags'], ['data', 'Test data'], ['crash', 'Crashes'], ['reports', 'AI reports'], ['owners', 'Owners'], ['access', 'Access'], ['release', 'Release approval']];
const COMING_NEXT = 'Next update: Smarty everywhere. Your AI study assistant on every screen, aware of what you’re viewing, and able to make tests, plans, notes and flashcards for you.';
const comingNextHTML = () => `<p class="fine coming-next">${icon('sparkles', 14)} <b>Coming next:</b> ${esc(COMING_NEXT.replace(/^Next update: /, ''))}</p>`;

export const updPrefs = () => ({ auto: true, last: 0, ...(readJSON('prvlar-update', {}) || {}) });
const updateNote = () => isNative() && platform() === 'android'
  ? 'Updates install over this app and keep your documents, cards and progress (same signing key, newer version).'
  : 'Opens the download page for the newest version.';

export async function runUpdateCheck(manual) {
  const u = state.update; if (u.busy) return;
  u.busy = 'check'; u.error = ''; if (manual) render();
  try {
    const { status, release } = await checkForUpdate(VERSION);
    u.status = status; u.release = release; writeJSON('prvlar-update', { ...updPrefs(), last: Date.now() });
    if (status === 'newer') u.dialog = true;
  } catch (e) { if (manual) u.error = e.message || 'Could not check for updates.'; }
  finally { u.busy = ''; }
  if (manual || u.dialog) render();
}

export function autoCheckUpdate() {
  if (!UPDATE_REPO || platform() !== 'android') return;
  const p = updPrefs(); if (!p.auto || VERSION === 'dev' || Date.now() - (p.last || 0) < AUTO_INTERVAL) return;
  setTimeout(() => runUpdateCheck(false), 4000);
}

export const reportRepo = () => UPDATE_REPO || (/github\.io$/.test(location.hostname) && location.pathname.split('/').filter(Boolean)[0] ? `${location.hostname.split('.')[0]}/${location.pathname.split('/').filter(Boolean)[0]}` : '') || PUBLIC_REPORT_REPO;
export const autoReportsOn = () => readJSON('prvlar-report-auto', false) === true && isAdult();
export const diagNow = () => ({ version: VERSION, platform: platform(), userAgent: navigator.userAgent, screen: `${innerWidth}×${innerHeight}`, theme: state.theme, online: navigator.onLine, log: [...crashes().slice(-5).map(c => 'crash: ' + c.msg), ...logs.all().filter(l => l.lvl === 'error' || l.lvl === 'warn').slice(-10).map(l => `${l.lvl}: ${l.msg}`)] });

export function reportNow() {
  const r = state.reportForm || {};
  const text = document.getElementById('rp-text')?.value ?? r.text ?? '';
  const contact = document.getElementById('rp-contact')?.value ?? r.contact ?? '';
  const diag = document.getElementById('rp-diag')?.checked ?? r.diag;
  Object.assign(state.reportForm, { text, contact, diag });
  if (!text.trim()) throw Error('Describe the problem first.');
  const rep = buildReport({ text, kind: 'user', diag: diag ? diagNow() : null, contact, error: r.error || null });
  if (r.shot) rep.screenshot = r.shot;
  return rep;
}

export async function autoReport(err) {
  if (!autoReportsOn()) return;
  const rep = buildReport({ kind: 'auto', error: err instanceof Error ? err : Error(String(err?.message || err)), diag: { ...diagNow(), log: [] } });
  if (/ResizeObserver|Script error\.?$|AbortError|NetworkError|Failed to fetch|Load failed/i.test(rep.error.message)) return;
  if (!allowReport(localStorage, rep)) return;
  repEnqueueProblem(rep);
  if (navigator.onLine !== false && reportsConfigured() && ui.repRetry) ui.repRetry().catch(() => {});
}

export function reportHTML() {
  const r = state.reportForm || (state.reportForm = { text: '', diag: true, shot: '' }), sent = state.reportSent;
  const email = runtime.REPORT_EMAIL || PUBLIC_REPORT_EMAIL, repo = reportRepo();
  return `${backHead('Report a problem')}<div class="view narrow"><section class="card report-card"><h1 class="h2">${icon('bug', 22)}Report a problem</h1>
<p class="fine">Tell us what happened. Reports go to the app’s developer; we can’t reply unless you leave a contact.</p>
<label class="field"><span>What went wrong?</span><textarea class="input" id="rp-text" rows="6" maxlength="4000" placeholder="What did you do, what did you expect, what happened instead?">${esc(r.text)}</textarea></label>
<label class="btn outline file-btn">${icon('camera', 17)}<span>${r.shot ? 'Screenshot added' : 'Add a screenshot (optional)'}</span><input type="file" accept="image/*" data-rpshot hidden></label>${r.shot ? ` <button class="btn ghost sm" data-action="rpShotRm">Remove</button>` : ''}
<label class="toggle-row compact"><span><b>Include diagnostics</b><span>App version, platform, screen size, theme and recent app errors. No documents, names, emails or keys.</span></span><input type="checkbox" class="switch" id="rp-diag"${r.diag ? ' checked' : ''}></label>
<label class="field"><span>Contact (optional)</span><input class="input" id="rp-contact" maxlength="120" placeholder="Email or handle, only if you want a reply" value="${esc(r.contact || '')}" autocomplete="off"></label>
<div class="code-acts"><button class="btn primary" data-action="rpSend">${icon('send', 17)}Send report</button>${email ? `<button class="btn outline" data-action="rpMail">Email developer</button>` : ''}${repo ? `<button class="btn outline" data-action="rpIssue">${icon('share', 17)}Open GitHub issue</button>` : ''}${isNative() ? `<button class="btn outline" data-action="rpShare">Share report</button>` : ''}<button class="btn outline" data-action="rpCopy">Copy report</button></div>
${sent ? `<p class="status ${esc(state.reportSentTone || 'ok')}" role="status">${esc(sent)}</p>` : ''}
<label class="toggle-row compact"><span><b>Send crash reports automatically</b><span>When the app hits an error, send the error message, app version and platform (never your documents or personal data). A few per day at most.</span></span><input type="checkbox" class="switch" id="rp-auto"${autoReportsOn() ? ' checked' : ''}${isAdult() ? '' : ' disabled aria-describedby="rp-auto-why"'}></label>${isAdult() ? '' : '<p class="fine" id="rp-auto-why">Needs the 18+ confirmation (Settings › Data and backup).</p>'}</section></div>`;
}

export async function cloudDo(fn) { state.busy = 'sync'; render(); try { await fn(); } catch (e) { toast(e.message || 'Something went wrong.', 'error'); } finally { state.busy = ''; render(); } }
export const packPass = () => { const el = document.getElementById('pack-pass'), v = el?.value || ''; if (el) el.value = ''; return v; };

const SEED = 'seed-';
export async function devSeed() {
  const doc = { id: SEED + 'doc', title: 'Sample: Thermodynamics basics', created: Date.now(), seed: true, sections: [{ id: 's1', title: 'First law', text: 'Energy is conserved: ΔU = Q − W. Heat added minus work done by the system.', level: 1 }, { id: 's2', title: 'Entropy', text: 'Entropy measures disorder; in an isolated system it never decreases.', level: 1 }] };
  await saveDocument(doc);
  for (const [i, [topic, ok]] of [['Entropy', 0], ['Recursion', 0], ['First law', 1]].entries()) {
    await recordTrace({ id: SEED + 't' + i, kind: 'practice', at: Date.now() - i * 1000, topic, summary: 'seed', steps: [], topics: [{ topic, right: ok, total: 1 }], mistakes: ok ? [] : [{ topic, prompt: 'Seeded question', note: 'seed' }], seed: true });
  }
  state.docs = await getDocuments(); toast('Test data added.', 'ok'); render();
}
export async function devUnseed() {
  await db.documents.where('id').startsWith(SEED).delete();
  await db.traces.where('id').startsWith(SEED).delete();
  state.docs = await getDocuments();
  state.traces = await getTraces();
  toast('Test data removed.', 'ok');
  render();
}

export function viewMore() {
  const g = GROUPS.find(x => x.tab === 'more');
  return `${backHead('More')}<div class="view narrow hub"><h1 class="title page-title">More</h1>${hubList(g.links)}<p class="fine center">Prvlar ${esc(VERSION)} · Made by Vansh</p></div>`;
}

export function viewResults() {
  const list = state.attempts;
  const avg = list.length ? Math.round(list.reduce((s, a) => s + pctOf(a), 0) / list.length) : 0, best = list.length ? Math.max(...list.map(pctOf)) : 0;
  return `${backHead('Results')}<div class="view narrow">${list.length ? `<section class="stats3"><div class="stat"><b>${list.length}</b><span>${list.length === 1 ? 'Test' : 'Tests'}</span></div><div class="stat"><b>${avg}%</b><span>Average</span></div><div class="stat good"><b>${best}%</b><span>Best</span></div></section>` : ''}
${list.length ? `<ul class="attempts">${list.map(attemptRow).join('')}</ul>` : `<div class="empty card">${icon('trophy', 34)}<h2>No tests yet</h2><p>Your scores and the model answers are kept here, even if you later delete the document.</p><button class="btn primary" data-view="test">${icon('test', 18)}Take a test</button></div>`}</div>`;
}

function fallbackHTML() {
  const f = state.fb;
  return `<details class="fb-box"${f.on ? ' open' : ''}><summary><b>Backup services (fallback)</b></summary>
<label class="toggle-row"><span><b>If a service fails, try the next one</b><span>Used when a service can’t be reached, rejects the key or hits its limit.</span></span><input type="checkbox" id="fb-on"${f.on ? ' checked' : ''}><span class="switch${f.on ? ' is-on' : ''}" aria-hidden="true"><span></span></span></label>
<ol class="fb-order">${f.order.map((id, i) => `<li><span>${i + 1}. ${FB_NAME[id]}</span>${i ? `<button class="icon-btn soft" data-fbup="${i}" aria-label="Move ${FB_NAME[id]} up">↑</button>` : ''}</li>`).join('')}</ol>
<label class="field"><span>Google AI key, starts with AIza (backup)${packMark(f.gemini)}</span><input class="input" id="fb-gemini" type="password" value="${esc(f.gemini)}" placeholder="AIza…" autocomplete="off"></label>
<label class="field"><span>Fast AI key, starts with gsk_ (backup)${packMark(f.groq)}</span><input class="input" id="fb-groq" type="password" value="${esc(f.groq)}" placeholder="gsk_…" autocomplete="off"></label>
<label class="field"><span>Custom endpoint (standard chat API)${packMark(f.url)}</span><input class="input" id="fb-url" ${runtime.PACK_KEYS.has(f.url) ? 'type="password" ' : ''}value="${esc(f.url)}" placeholder="http://192.168.1.20:3001/v1" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
<div class="row"><label class="field"><span>Endpoint key (optional)</span><input class="input" id="fb-key" type="password" value="${esc(f.key)}" autocomplete="off"></label><label class="field"><span>Model</span><input class="input" id="fb-model" value="${esc(f.model)}" placeholder="auto" autocomplete="off" autocapitalize="off"></label></div>
<p class="fine">Plain http:// works only for this device and your local network; use https:// for internet addresses.${ED.serverNote}</p></details>`;
}

function accountHTML() {
  const a = account(), st = syncStatus(), p = syncPrefs(), busy = state.busy === 'sync';
  const head = '<h2 class="h2" id="acct-h">Account and sync</h2>';
  if (!cloudAvailable()) return `<section class="card" aria-labelledby="acct-h">${head}<p class="fine">Prvlar works fully without an account. Everything is saved on this device; use Data and backup to move it.${__PUBLIC__ ? '' : ' Google sync is off in this build (no Google client ID configured).'}</p></section>`;
  if (!a) { preloadGis(); return `<section class="card" aria-labelledby="acct-h">${head}<p>Optional: sign in with Google to back up and sync your documents, notes and progress across devices. It is stored only in a hidden app folder in <b>your own</b> Google Drive. Your synced data never passes through a Prvlar server, and we can't see it. (Only Smarty’s free AI option and AI answer reports use Prvlar’s small relay; see the Privacy policy.)</p><button class="btn outline big block g-btn" data-action="cloudSignIn"${state.busy ? ' disabled' : ''}>${busy ? '<span class="spin"></span>' : icon('login', 20)}Sign in with Google</button><p class="fine">Asks only for your name, email and access to this app's own Drive folder (not your other files).</p></section>`; }
  return `<section class="card" aria-labelledby="acct-h">${head}<div class="acct-row">${icon('user', 22)}<div><b>${esc(a.name || a.email)}</b><span class="fine">${esc(a.email)}</span></div></div>
<p class="sync-line">${st.error ? `${icon('cloudOff', 16)} <span class="bad">${esc(st.error)}</span>` : st.at ? `${icon('cloud', 16)} Last synced ${new Date(st.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} · ${fmtBytes(st.size)} in your Drive${st.conflicts ? ` · ${st.conflicts} conflict${st.conflicts === 1 ? '' : 's'} resolved (newest kept)` : ''}` : `${icon('cloud', 16)} Not synced yet`}</p>
${st.reason === 'scope' ? `<div class="code-acts"><button class="btn primary" data-action="cloudGrant"${state.busy ? ' disabled' : ''}>${icon('cloud', 18)}Allow Drive access</button></div><p class="fine">On Google's screen, tick the box that lets Prvlar see and manage its own app data in your Drive.</p>` : ''}<div class="code-acts"><button class="btn primary" data-action="cloudSync"${state.busy ? ' disabled' : ''}>${busy ? '<span class="spin"></span>' : icon('refresh', 18)}Sync now</button><button class="btn outline" data-action="cloudSignOut">${icon('logout', 18)}Sign out</button></div>
<label class="toggle-row compact"><span><b>Sync automatically</b><span>On open, after changes and every 10 minutes while online.</span></span><input type="checkbox" class="switch" id="sync-auto"${p.auto ? ' checked' : ''}></label>
<label class="toggle-row compact"><span><b>Encrypt my cloud copy</b><span>AES-GCM with a passphrase only you know. If you forget it, the cloud copy can't be read.</span></span><input type="checkbox" class="switch" id="sync-encrypt"${p.encrypt ? ' checked' : ''}></label>
${p.encrypt ? `<div class="code-acts"><button class="btn outline sm" data-action="cloudPass">${icon('lock', 16)}${hasPassphrase() ? 'Change passphrase' : 'Enter passphrase'}</button></div><label class="toggle-row compact"><span><b>Include my AI keys</b><span>Only inside the encrypted copy.</span></span><input type="checkbox" class="switch" id="sync-keys"${p.keys ? ' checked' : ''}></label>` : '<p class="fine">AI keys are never synced unless you turn on encryption.</p>'}
<button class="btn ghost danger" data-action="cloudDelete">${icon('trash', 18)}Delete cloud data</button></section>`;
}

function themeProfile() {
  return `<section class="th-only th-profile"><div class="th-avatar sm" aria-hidden="true"></div><div><b>My study space</b><span>${state.docs.length} ${state.docs.length === 1 ? 'document' : 'documents'} · ${state.cards.length} cards</span></div></section>`;
}

export function viewSettings() {
  const server = usingServer(), p = preset();
  const opts = [['cloud', 'Your own AI key (free or paid)'], ...Object.entries(SERVER_PRESETS).map(([k, v]) => [k, v.label + (SELF_HOSTED.includes(k) ? ' (self-hosted)' : '')])];
  const port = (p.url.match(/:(\d+)\//) || [null, '3001'])[1];
  const sub = server ? `Connect to your ${SERVER_PRESETS[state.ai.mode]?.brand ? SERVER_PRESETS[state.ai.mode].brand : state.ai.mode === 'omniroute' ? 'AI router' : state.ai.mode === 'litertlm' ? 'offline model' : 'AI'} service` : 'Connect your own AI key (free or paid)';
  const conn = state.conn ? `<div class="conn-box ${state.conn.ok ? 'ok' : 'err'}" role="status">${icon(state.conn.ok ? 'checkCircle' : 'alert', 22)}<div><b>${state.conn.ok ? 'Connected' : 'Not connected'}</b><span>${esc(state.conn.text)}</span></div></div>` : '';
  const theme = [['system', 'Device', 'Follows your phone'], ['light', 'Light', 'Bright and clear'], ['dark', 'Dark', 'Navy, easy at night'], ['aesthetic', 'Aesthetic', 'Soft pastels'], ['anime', 'Anime', 'Pink, purple and cyan'], ['glass', 'Glass', 'Frosted glass'], ['oldmoney', 'Old Money', 'Navy, ivory and gold'], ['vintage', 'Vintage', 'Stickers and paper'], ['royal', 'Royal', 'Maroon and gold'], ['royal-ivory', 'Royal Ivory', 'Ivory and gold, for daytime']];
  const rd = state.reading;
  const where = isNative() ? (platform() === 'ios' ? 'iPhone or iPad' : 'Android phone or tablet') : isElectron() ? 'Windows PC' : 'browser';
  return `${backHead('Settings')}<div class="view narrow settings">
${themeProfile()}
<nav class="set-jump" aria-label="Settings sections">${[['acct-h', 'Account'], ['prof-h', 'Profile'], ['look-h', 'Appearance'], ['ai-h', 'Smarty’s brain'], ['studyset-h', 'Study'], ['notif-h', 'Notifications'], ['data-h', 'Data'], ['legal-h', 'About']].map(([id, l]) => `<a href="#settings" data-go="settings:${id}">${l}</a>`).join('')}</nav>
${accountHTML()}
<section class="card" aria-labelledby="prof-h"><h2 class="h2" id="prof-h">Profile</h2><label class="field"><span>Your name (for the greeting)</span><input class="input" id="set-name" value="${esc(userName())}" placeholder="Optional" maxlength="40" autocomplete="nickname"></label><label class="field"><span>What you study</span><select class="input select" id="set-stream"><option value="">Not set</option>${STREAMS.map(([v, l]) => `<option value="${v}"${userStream() === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label><h3 class="h3">App text size</h3>${uiSizeSeg()}</section>
<section class="card" aria-labelledby="look-h"><h2 class="h2" id="look-h">Appearance</h2><div class="theme-grid" role="radiogroup" aria-labelledby="look-h">${theme.map(([v, l, sub]) => `<button class="theme-opt${state.theme === v ? ' is-on' : ''}" role="radio" aria-checked="${state.theme === v}" data-theme-set="${v}"><span class="theme-swatch sw-${v}" aria-hidden="true"><i></i><i></i><i></i></span><b>${l}</b><span>${sub}</span></button>`).join('')}</div>
${state.theme === 'glass' ? `<h3 class="h3">Glass background</h3><div class="row"><button class="btn outline sm${!state.glassBg ? ' is-on' : ''}" data-action="glassDefault">Default photo</button><label class="btn outline sm file-btn${state.glassBg && state.glassBg !== 'none' ? ' is-on' : ''}">${icon('upload', 16)}<span>Choose your own</span><input type="file" data-glassbg accept="image/*"></label><button class="btn outline sm${state.glassBg === 'none' ? ' is-on' : ''}" data-action="glassNone">No photo</button></div><p class="fine">Your picture stays on this device.</p>` : ''}
<h3 class="h3" id="fs-h">Reading text size</h3><div class="size-row"><button class="icon-btn soft" data-font="-1" aria-label="Smaller text"${rd.size <= 0.8 ? ' disabled' : ''}>${icon('type', 16)}</button><input type="range" min="0.8" max="1.6" step="0.1" id="font-size" value="${rd.size}" aria-labelledby="fs-h"><button class="icon-btn soft" data-font="1" aria-label="Larger text"${rd.size >= 1.6 ? ' disabled' : ''}>${icon('type', 22)}</button><b class="size-val">${Math.round(rd.size * 100)}%</b></div>
<p class="reading size-preview">Sections, flashcards and test questions use this size.</p>
${speechSupported() ? `<label class="field"><span>Read-aloud speed</span><select class="input select" id="tts-rate">${[[0.75, 'Slow'], [1, 'Normal'], [1.25, 'Fast'], [1.5, 'Faster']].map(([v, l]) => `<option value="${v}"${rd.rate === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}</section>
${keyHelpHTML()}<section class="card ai-card" aria-labelledby="ai-h"><div class="ai-card-head"><span class="ai-tile">${icon('settings', 24)}</span><div><h1 id="ai-h">AI Settings</h1><p>${sub}</p></div></div>
<label class="field"><span>Service</span><select class="input select" id="aimode">${opts.map(([v, l]) => `<option value="${v}"${state.ai.mode === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
${server ? `<label class="field"><span>API endpoint</span><input class="input" id="aiurl" value="${esc(state.ai.url)}" placeholder="${esc(p.url || 'https://your-server.com/v1')}" autocomplete="off" autocapitalize="off" inputmode="url" spellcheck="false"></label>` : ''}
<label class="field"><span>API key${state.ai.mode === 'litertlm' ? ' (leave empty)' : server ? ' (if your server needs one)' : ''}${packMark(state.key)}</span><div class="input-wrap"><input class="input" id="apikey" type="${state.showKey && !runtime.PACK_KEYS.has(state.key) ? 'text' : 'password'}" value="${esc(state.key)}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${server ? 'Optional' : 'Paste your key'}"><button class="eye" data-action="toggleKey" aria-label="${state.showKey ? 'Hide key' : 'Show key'}">${icon(state.showKey ? 'eyeOff' : 'eye', 20)}</button></div></label>
${!server ? `<p class="detected" id="detected"${state.key.trim() ? '' : ' hidden'}>${state.key.trim() ? `${icon('checkCircle', 16)}Detected: ${esc(providerFor(state.key).name)}` : ''}</p>` : ''}
${server ? `<label class="field"><span>Model</span><div class="composer"><input class="input" id="aimodel" list="aimodels" value="${esc(state.ai.model)}" placeholder="${esc(p.model || 'auto')}" autocomplete="off" autocapitalize="off" spellcheck="false"><button class="btn outline sm" data-action="fetchModels"${state.busy ? ' disabled' : ''}>${state.busy === 'models' ? '<span class="spin"></span>' : icon('download', 16)}Fetch models</button></div><datalist id="aimodels"><option value="auto">${(state.models || []).map(m => `<option value="${esc(m)}">`).join('')}</datalist></label>${state.models ? `<p class="fine">${plural(state.models.length, 'model')} found. Pick one or keep “auto”.</p>` : ''}
<label class="toggle-row"><span><b>Model can see images</b><span>Sends question figures as pictures (vision models only).</span></span><input type="checkbox" id="aivision"${state.ai.vision ? ' checked' : ''}><span class="switch${state.ai.vision ? ' is-on' : ''}" aria-hidden="true"><span></span></span></label>` : ''}
<label class="toggle-row"><span><b>Remember the key on this device</b><span>Saved only in this app’s storage on this device.</span></span><input type="checkbox" id="remember"${state.remember ? ' checked' : ''}><span class="switch${state.remember ? ' is-on' : ''}" aria-hidden="true"><span></span></span></label>
<div class="conn-row"><span class="conn-label">${icon('plug', 20)}Test connection</span><button class="btn primary sm" data-action="testConn"${state.busy ? ' disabled' : ''}>${state.busy === 'conn' ? '<span class="spin"></span>Testing' : 'Test'}</button></div>
${conn}
<div class="help">${server ? `<p>${SERVER_HELP[state.ai.mode] || SERVER_HELP.custom}</p><p>Server on this device: keep <code>localhost</code>. On another computer: use its Wi-Fi address, for example <code>http://192.168.1.20:${port}/v1</code>.</p>`
    : '<p>Free key: from Google at aistudio.google.com/apikey (starts with AIza). Keys starting with gsk_ (free) or sk- (paid) from other supported providers also work.</p><p>Free tiers may use what you send to improve their models, so avoid confidential documents on a free key.</p>'}</div>
${fallbackHTML()}
<p class="fine with-icon">${icon('lock', 15)}${state.remember ? 'Your key stays on this device and is sent only to the AI service you chose.' : 'Your key is forgotten when you close the app.'}</p></section>
<section class="card" aria-labelledby="runner-h"><h2 class="h2" id="runner-h">Code runner (optional)</h2><p class="fine">Smarty Code runs JavaScript and Python on this device. For C, C++ and Java you can add your own Judge0-compatible runner; your code is sent to it. Without one, Smarty does a clearly labelled simulated dry run.</p><label class="field"><span>Runner URL</span><input class="input" id="runner-url" type="url" inputmode="url" placeholder="https://your-runner.example.com" value="${esc(runnerCfg().url)}"></label><label class="field"><span>Key (optional)</span><input class="input" id="runner-key" type="password" autocomplete="off" value="${esc(runnerCfg().key)}"></label></section>
<section class="card" aria-labelledby="studyset-h"><h2 class="h2" id="studyset-h">Study</h2>
<label class="toggle-row"><span><b>Make flashcards from wrong answers</b><span>After each test, questions you got wrong become flashcards.</span></span><input type="checkbox" id="autocards"${autoCards() ? ' checked' : ''}><span class="switch${autoCards() ? ' is-on' : ''}" aria-hidden="true"><span></span></span></label></section>
<section class="card" aria-labelledby="notif-h"><h2 class="h2" id="notif-h">Notifications</h2><p class="muted">${state.notifPerm === 'granted' ? 'Notifications are on.' : 'Allow notifications to get reminders and focus-timer alerts.'}</p><div class="row"><button class="btn outline" data-view="planner">${icon('bell', 18)}Reminders and goals</button><button class="btn outline" data-view="focus">${icon('timer', 18)}Focus timer alerts</button></div></section>
<section class="card" aria-labelledby="data-h"><h2 class="h2" id="data-h">Data and backup</h2><p class="muted">Documents, notes, flashcards, planner, study time, progress and results are stored only on this device${state.storage ? ` (${fmtBytes(state.storage.used)} used)` : ''}. Uninstalling the app or clearing its data deletes them, so back up now and then.</p>
<div class="row"><button class="btn outline" data-action="exportBackup">${icon('download', 18)}Back up</button><button class="btn outline" data-action="exportBackupEnc">${icon('lock', 18)}Encrypted backup</button><label class="btn outline file-btn">${icon('upload', 18)}<span>Restore</span><input type="file" data-restore accept=".json,application/json" aria-label="Restore a backup"></label></div>
<label class="toggle-row age-row"><span><b>I’m 18 or older</b><span>${isAdult() ? `Confirmed${confirmedOn() ? ' on ' + esc(confirmedOn()) : ''}: online AI, Google sign-in and reports are available. Only this confirmation and its date are stored.` : 'Not confirmed: online AI, Google sign-in and reports stay off. Every offline feature works.'}</span></span><input type="checkbox" data-pref099="age"${isAdult() ? ' checked' : ''}><span class="switch${isAdult() ? ' is-on' : ''}" aria-hidden="true"><span></span></span></label>
<label class="toggle-row"><span><b>Online AI allowed</b><span>${localStorage.getItem('prvlar-ai-consent') === '1' ? 'On: AI features may send the needed text to your AI service. Turn off to keep everything on this device.' : 'Off: nothing is sent to an AI service. Prvlar asks before any AI feature is used.'}</span></span><input type="checkbox" data-pref099="ai"${localStorage.getItem('prvlar-ai-consent') === '1' ? ' checked' : ''}><span class="switch${localStorage.getItem('prvlar-ai-consent') === '1' ? ' is-on' : ''}" aria-hidden="true"><span></span></span></label>
<label class="toggle-row"><span><b>Save crash reports</b><span>${crashEnabled() ? 'On: errors are saved on this device, with keys and emails removed. Nothing is sent unless “Send crash reports automatically” (Send a suggestion) is on.' : 'Off (the default): nothing is saved. Turn on to keep errors on this device for troubleshooting. Nothing is sent unless “Send crash reports automatically” is on.'}</span></span><input type="checkbox" data-pref099="crash"${crashEnabled() ? ' checked' : ''}><span class="switch${crashEnabled() ? ' is-on' : ''}" aria-hidden="true"><span></span></span></label>
${crashEnabled() ? (crashReports().length ? `<div class="row"><button class="btn outline sm" data-action="copyCrash">${icon('copy', 16)}Copy ${plural(crashReports().length, 'crash report')}</button></div>` : '<p class="fine">No crash reports saved.</p>') : ''}
<div class="danger-zone"><p class="fine"><b>Delete all data on this device</b>: documents, notes, flashcards, tests, planner, progress, Smarty chats, settings, keys and reports. Reports already sent to the developer are not deleted by this; ask by email to have them removed. ${account() ? 'Your Google Drive copy is not touched (use Account › Delete cloud data for that).' : ''}</p><button class="btn ghost danger" data-action="wipeAll">${icon('trash', 18)}Delete all data</button></div></section>
<section class="card about"><span class="about-logo">${logo()}</span><div><b>Prvlar ${esc(VERSION)}</b><p class="fine">Running on this ${where}. Apps for Android 6 or later and Windows 10 or later. On iPhone, iPad and other devices, use it in a current browser (it can be added to the Home Screen); there is no App Store app yet.</p><button class="link-btn" data-view="about">${icon('info', 16)}About us and suggestions</button></div></section>
<section class="card" aria-labelledby="legal-h"><h2 class="h2" id="legal-h">About and legal</h2><div class="row"><button class="btn outline sm" data-view="about">About us</button><button class="btn outline sm" data-view="privacy">Privacy policy</button><button class="btn outline sm" data-view="terms">Terms</button><button class="btn outline sm" data-view="licenses">Licences</button></div></section>
</div>`;
}

export const viewPrivacy = () => `${backHead('Privacy policy')}<div class="view narrow legal"><section class="card">${privacyHTML({ version: VERSION, updateCheck: !!UPDATE_REPO })}</section></div>`;
export const viewTerms = () => `${backHead('Terms and disclaimer')}<div class="view narrow legal"><section class="card">${termsHTML()}</section></div>`;

const FEATURES = () => [
  ['map', 'Study map', 'Import notes, textbooks or papers and get a map of every topic and section.'],
  ['bulb', 'AI tutor, your own key', 'Simple explanations and answers from the AI provider you pick, using your key.'],
  ['cards', 'Flashcards that space themselves', 'Spaced repetition brings each card back just before you forget it.'],
  ['test', 'Exam-pattern tests', 'Practice in the style of JEE, NEET, GATE, UPSC, CAT and CBSE, plus End Sem prep from your own past papers' + ED.aboutTest + '.'],
  ['timer', 'Planner and focus timer', 'Goals, reminders and Pomodoro sessions.'],
  ['trend', 'Progress and streaks', 'See what you have mastered and keep your study streak going.'],
  ['sun', 'Seven themes', 'Light, Dark, Aesthetic, Glass, Anime, Old Money and Vintage, or follow your device.'],
  ['refresh', 'Update checker', 'Finds new versions and installs them over the app, keeping your data.']
];
const initials = n => n.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');
const teamCardHTML = m => `<li class="team-card"><span class="dev-avatar tone-${m.tone}" aria-hidden="true">${esc(initials(m.name))}</span><div class="team-text"><b class="team-name">${esc(m.name)}</b><span class="team-role">${esc(m.role)}</span><span class="team-facts">${[m.course, m.batch].filter(Boolean).map(f => `<span>${esc(f)}</span>`).join('')}</span></div></li>`;

function androidInstallCardHTML() {
  return `<section class="card" aria-labelledby="android-install-h"><h2 class="h2" id="android-install-h">${icon('phone', 20)}How to install on Android</h2>
<p class="fine">Use these steps when you install or update Prvlar from an APK file.</p>
${androidInstallListHTML(VERSION)}</section>`;
}

function updateCardHTML() {
  if (!UPDATE_REPO || platform() !== 'android') return `<section class="card"><h2 class="h2">Updates</h2><p class="muted">Prvlar ${esc(VERSION)}. ${isNative() && platform() === 'android' ? 'Updates arrive through the store where you installed the app.' : isNative() ? 'Updates arrive through the App Store.' : 'The website updates itself: reload to get the newest version.'}</p>${!isNative() ? `<div class="row"><a class="btn primary" href="./download/">${icon('download', 18)}Download Android &amp; Windows app</a></div>` : ''}${comingNextHTML()}</section>`;
  const u = state.update, p = updPrefs(), r = u.release;
  const status = u.busy === 'check' ? '<span class="spin"></span>Checking…' : u.busy === 'download' ? `<span class="spin"></span>Downloading ${u.progress ? u.progress + '%' : '…'}`
    : u.error ? `${icon('alert', 16)}${esc(u.error)}` : u.status === 'current' ? `${icon('checkCircle', 16)}You have the latest version${r ? ` (${esc(r.version)})` : ''}.`
      : u.status === 'newer' ? `${icon('sparkles', 16)}Version ${esc(r.version)} is available.` : p.last ? `Last checked ${esc(new Date(p.last).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }))}.` : '';
  return `<section class="card update-card" aria-labelledby="upd-h"><h2 class="h2" id="upd-h">${icon('download', 20)}App updates</h2>
<p class="fine">You have Prvlar <b>${esc(VERSION)}</b>. ${updateNote()}</p>
<div class="row"><button class="btn primary" data-action="checkUpdate"${u.busy ? ' disabled' : ''}>${icon('refresh', 18)}Check for updates</button>${u.status === 'newer' ? `<button class="btn outline" data-action="showUpdate">See what's new</button>` : ''}</div>
<p class="upd-status${u.error ? ' is-err' : ''}" role="status">${status}</p>
<label class="toggle-row"><span><b>Check automatically</b><span>At most once a day, when the app opens.</span></span><input type="checkbox" id="autoupdate"${p.auto ? ' checked' : ''}><span class="switch${p.auto ? ' is-on' : ''}" aria-hidden="true"><span></span></span></label>${comingNextHTML()}</section>`;
}

export function viewAbout() {
  const d = runtime.TEAM[0], msg = encodeURIComponent(`Hi ${d.name}, I have a suggestion for Prvlar: `);
  return `${backHead('About us')}<div class="view narrow about-view">
<section class="card about-hero"><span class="about-logo">${logo()}</span><div><h1 class="dev-name">Prvlar</h1><p class="dev-role">Version ${esc(VERSION)}</p><p class="dev-credit">Made by Vansh</p><p class="dev-credit beta">Beta testers: Ashish Arora</p></div></section>
<section class="card" aria-labelledby="ab-what"><h2 class="h2" id="ab-what">About Prvlar</h2>
<p class="dev-note name-note">Prvlar is named after five siblings of the Bahamanwa family.</p>
<p class="dev-note">Prvlar turns your own documents into a study map. Learn one section at a time with simple explanations, then test yourself until it sticks. It is built by students${ED.who}, for students.</p></section>
<section class="card" aria-labelledby="ab-team"><h2 class="h2" id="ab-team">The team</h2><ul class="team-list">${runtime.TEAM.map(teamCardHTML).join('')}</ul></section>
<section class="card" aria-labelledby="ab-feat"><h2 class="h2" id="ab-feat">What you can do</h2><ul class="feat-list">${FEATURES().map(([ic, t, s]) => `<li><span class="feat-ic">${icon(ic, 19)}</span><span><b>${esc(t)}</b><span>${esc(s)}</span></span></li>`).join('')}</ul></section>
<section class="card" aria-labelledby="ab-priv"><h2 class="h2 with-icon" id="ab-priv">${icon('lock', 19)}Privacy</h2>
<ul class="priv-list"><li>Your documents, notes, flashcards, plans and results are stored only on this device.</li>
<li>AI requests go only to the AI provider or server you choose, using your own key.</li>
<li>No accounts, no ads, no analytics or tracking.</li>
<li>The only other connection is the update check to GitHub, which you can turn off below.</li></ul></section>
${updateCardHTML()}
${androidInstallCardHTML()}
<section class="card" aria-labelledby="ab-say"><h2 class="h2" id="ab-say">Suggestions</h2>
${d.whatsapp ? `<p class="dev-note">Have an idea or found a bug? Leave ${esc(d.name)} a WhatsApp message at <b>${esc(d.shown)}</b>.</p>
<a class="btn big block wa-btn" href="https://wa.me/${d.whatsapp}?text=${msg}" target="_blank" rel="noopener">${icon('chat', 20)}Message on WhatsApp</a>` : '<p class="dev-note">Have an idea or found a bug? Send feedback through the store page where you got the app.</p>'}</section>
<section class="card" aria-labelledby="ab-cred"><h2 class="h2" id="ab-cred">Credits</h2><p class="fine">Icons by Lucide (ISC) and the Inter and Urbanist typefaces (SIL Open Font License), plus other open-source libraries. Smarty’s design is inspired by <a href="https://github.com/HKUDS/DeepTutor" target="_blank" rel="noopener">DeepTutor</a> (HKUDS, Apache-2.0) and the paper by Zhao et al., 2026 (<a href="https://arxiv.org/abs/2604.26962" target="_blank" rel="noopener">arXiv:2604.26962</a>); Smarty is original code.</p>
<button class="link-btn" data-action="toggleNotices" aria-expanded="${state.notices ? 'true' : 'false'}">${icon('info', 16)}${state.notices ? 'Hide' : 'Show'} open-source notices</button>
${state.notices ? `<pre class="notices">${esc(NOTICES)}</pre>` : ''}</section>
<section class="card"><h2 class="h2">Legal</h2><div class="row"><button class="btn outline sm" data-view="privacy">Privacy policy</button><button class="btn outline sm" data-view="terms">Terms and disclaimer</button><button class="btn outline sm" data-view="licenses">Open-source licences</button></div></section>
<p class="fine center with-icon made-with">${icon('heart', 15)}Made by students, for students.</p>
</div>`;
}

export function viewBeta() {
  if (!canDo('beta')) return `${backHead('Beta features')}<div class="view narrow"><section class="card"><p>Beta features are for beta testers. Sign in with a tester Google account.</p></section></div>`;
  return `${backHead('Beta features', ownerBadge())}<div class="view narrow beta-view"><section class="card"><h2 class="h2">${icon('flask', 18)} Early features</h2><p class="fine">These may change or break. Turn one on, try it, and tell us how it went.</p>
${BETA_FLAGS.map(([k, l]) => `<label class="toggle-row compact"><span><b>${esc(l)}</b><span>${esc(k)}</span></span><input type="checkbox" class="switch" data-devflag="${k}"${flags()[k] ? ' checked' : ''}></label>`).join('') || '<p class="muted">No early features right now.</p>'}</section>
<section class="card"><h2 class="h2">${icon('bug', 18)} Found something?</h2><p class="fine">Reports include app diagnostics only unless you choose to add more.</p><button class="btn primary" data-view="report">Report a problem</button></section></div>`;
}

function ownerPackHTML() {
  const st = state.packStatus || ui.ownerPack?.status() || { status: 'off' };
  const label = { on: 'Active', off: 'Not loaded', locked: 'Locked — enter the passphrase', missing: 'Not in your Drive yet', error: 'Error' }[st.status] || st.status;
  return `<p class="fine">Owner-only content (exam-prep tools, defaults, theme art) lives in an encrypted owner pack in your own Google Drive’s hidden app folder, never in the app. It is cached encrypted on this device for offline use and removed when you sign out.</p>
<p><b>Status:</b> ${esc(label)}${st.version ? ` · pack ${esc(st.version)}` : ''}${st.built ? ` · built ${esc(fmtDate(st.built))}` : ''}</p>${st.error ? `<p class="status warn">${esc(st.error)}</p>` : ''}
<label class="field"><span>Owner-pack passphrase</span><input class="input" type="password" id="pack-pass" autocomplete="off" placeholder="Asked once; kept in secure storage"></label>
<div class="code-acts"><button class="btn primary" data-action="packUnlock">${icon('shield', 17)}Unlock from my Drive</button>
<label class="btn outline file-btn">${icon('upload', 17)}<span>Upload owner pack to my Drive</span><input type="file" data-packfile accept=".json,application/json"></label><label class="btn outline file-btn">${icon('file', 17)}<span>Import owner pack from file</span><input type="file" data-packfile="local" accept=".json,application/json"></label>
${ui.ownerPack?.isActive() ? `<button class="btn outline" data-action="packRemove">${icon('trash', 17)}Remove from this device</button>` : ''}</div>
<p class="fine">Build a pack with <code>npm run owner-pack</code>, unzip it and pick <code>owner-pack.json</code>. “Import from file” works without Drive and keeps the pack on this device only.</p>`;
}

export function viewDev() {
  if (!state.owner && !canDo('dev')) return `${backHead('Developer panel')}<div class="view narrow"><section class="card"><p>Developer tools are available in owner mode only (sign in with an owner Google account).</p></section></div>`;
  const tabs = state.owner ? DEV_TABS : DEV_TABS.filter(([k]) => CODEV_TABS.includes(k));
  const tab = tabs.some(([k]) => k === state.devTab) ? state.devTab : 'info', pre = x => `<pre class="code-out dev-pre">${esc(typeof x === 'string' ? x : JSON.stringify(x, null, 2))}</pre>`;
  let body = '';
  if (tab === 'info') {
    const nav = performance.getEntriesByType?.('navigation')?.[0], mem = performance.memory;
    body = pre({ version: VERSION, edition: __EDITION__, platform: platform(), native: isNative(), userAgent: navigator.userAgent, online: navigator.onLine, screen: `${innerWidth}×${innerHeight} @${devicePixelRatio}x`, theme: state.theme, renders: perf.renders, avgRenderMs: perf.renders ? +(perf.renderMs / perf.renders).toFixed(1) : 0, slowestRenderMs: +perf.slowest.toFixed(1), loadMs: nav ? Math.round(nav.loadEventEnd || nav.domComplete) : null, jsHeapMB: mem ? +(mem.usedJSHeapSize / 1e6).toFixed(1) : null, sync: syncStatus() });
  } else if (tab === 'logs') body = `<button class="btn outline sm" data-action="devClearLogs">Clear</button>${pre(logs.all().slice(-150).map(l => `${new Date(l.at).toLocaleTimeString()} ${l.lvl.toUpperCase()} ${l.msg}`).join('\n') || 'No log lines yet.')}`;
  else if (tab === 'ai') body = `<p class="fine">Keys and tokens are masked. ${flags()['verbose-ai'] ? 'Showing prompt previews.' : 'Turn on “verbose-ai” to see prompt previews.'}</p>${requests.all().slice().reverse().map(r => `<details class="dev-req"><summary><b>${r.status ?? 'ERR'}</b> ${esc(r.model || '')} · ${r.ms} ms · ${esc(r.url.slice(0, 80))}</summary>${pre({ ...r, preview: flags()['verbose-ai'] ? r.preview : '(hidden)' })}</details>`).join('') || '<p class="muted">No AI requests yet.</p>'}`;
  else if (tab === 'db') body = `<div class="code-acts">${(state.devCounts || []).map(([t, n]) => `<button class="chip-btn${state.devTable === t ? ' is-on' : ''}" data-devtable="${t}">${t} (${n})</button>`).join('') || '<button class="btn outline sm" data-action="devCount">Load tables</button>'}</div>${state.devTable ? `<div class="code-acts"><button class="btn outline sm" data-action="devExport">${icon('download', 16)}Export ${esc(state.devTable)} as JSON</button></div>${pre(maskSecrets(state.devRows || []))}` : ''}`;
  else if (tab === 'flags') body = FLAGS.map(([k, l]) => `<label class="toggle-row compact"><span><b>${esc(k)}</b><span>${esc(l)}</span></span><input type="checkbox" class="switch" data-devflag="${k}"${flags()[k] ? ' checked' : ''}></label>`).join('');
  else if (tab === 'data') body = `<p>Adds a sample document, a Smarty profile with weak topics and a few study traces, all tagged “seed”. Reset removes only seeded items.</p><div class="code-acts"><button class="btn primary" data-action="devSeed">Seed test data</button><button class="btn outline danger" data-action="devUnseed">Remove test data</button></div>`;
  else if (tab === 'errors') {
    const e = state.devErr || {}; const c = crashes();
    body = `<div class="code-acts"><button class="btn outline sm" data-action="devErrLoad"${state.busy ? ' disabled' : ''}>${icon('refresh', 16)}Refresh</button></div>
<h3 class="h3">Reports in your Sheet</h3>${runtime.REPORT_CSV ? (e.sheetErr ? `<p class="status warn">${esc(e.sheetErr)}</p>` : e.sheet ? (e.sheet.length ? `<ul class="dev-errs">${e.sheet.slice(-50).reverse().map(r => `<li><details><summary>${esc(r.at || r.Timestamp || '')} · <b>${esc(r.kind || '')}</b> ${esc((r.message || r.text || '').slice(0, 90))}</summary>${pre(JSON.stringify(r, null, 1))}</details></li>`).join('')}</ul>` : '<p class="muted">No reports yet.</p>') : '<p class="muted">Tap Refresh.</p>') : '<p class="fine">Add the Sheet’s published CSV link to the owner pack (reports.csv) to see automatic reports here. See docs/error-reports.md.</p>'}
<h3 class="h3">GitHub issues (user-report)</h3>${!reportRepo() ? '<p class="fine">No repository configured.</p>' : e.ghErr ? `<p class="status warn">${esc(e.ghErr)}</p>` : e.gh ? (e.gh.length ? `<ul class="dev-errs">${e.gh.map(i => `<li><a href="${esc(i.html_url)}" target="_blank" rel="noopener">#${i.number} ${esc(i.title)}</a> <span class="fine">${esc(i.state)} · ${new Date(i.created_at).toLocaleDateString()}</span></li>`).join('')}</ul>` : '<p class="muted">No issues.</p>') : '<p class="muted">Tap Refresh.</p>'}
<h3 class="h3">This device</h3>${c.length ? c.slice().reverse().slice(0, 15).map(x => `<details><summary>${new Date(x.at).toLocaleString()} · ${esc(x.msg.slice(0, 80))}</summary>${pre(x.stack || x.msg)}</details>`).join('') : '<p class="muted">No errors on this device.</p>'}`;
  } else if (tab === 'release') {
    const a = state.relApproved;
    body = `<section class="card rel-approve"><h3 class="h3">${icon('checkCircle', 18)}Release approval</h3><p>Installed build: <b>Prvlar ${esc(VERSION)}</b> · build <code>${esc(BUILD_ID)}</code></p>
<p class="fine">Test this build, then approve it. The release is published to everyone only after an owner approval exists for this exact version and build.</p>
${a && a.version === VERSION && a.buildId === BUILD_ID ? `<p class="ok-note">${icon('check', 16)} Approved ${esc(fmtDateTime(a.at))}.</p>` : ''}<button class="btn primary" data-action="relApprove"${state.owner && BUILD_ID !== 'dev' ? '' : ' disabled'}>${icon('checkCircle', 17)}Confirm and approve release</button></section>`;
  } else if (tab === 'reports') {
    const l = listReports().slice().reverse();
    body = `<div class="row"><button class="btn outline sm" data-action="devRepExport">${icon('download', 16)}Export</button><span class="fine">${plural(l.length, 'report')} on this device</span>${state.owner ? `<button class="btn primary sm" data-action="devRepFetch">${icon('download', 16)}Load all reports (server)</button>` : ''}</div>${state.serverReports ? `<h3 class="h3">All reports from users (${state.serverReports.length})</h3><ul class="sm-list srv-reports">${state.serverReports.slice().reverse().map(r => r.text || r.error ? `<li><b>${esc(r.kind || 'problem')}</b>${r.platform ? ` · ${esc(r.platform)}` : ''} · v${esc(r.version || '')} · ${esc(fmtDateTime(r.at))}${r.text ? `<br><span class="fine">${esc(String(r.text).slice(0, 300))}</span>` : ''}${r.error ? `<br><span class="fine"><b>Error:</b> ${esc(String(r.error).slice(0, 200))}</span>` : ''}${r.contact ? `<br><span class="fine"><b>Contact:</b> ${esc(r.contact)}</span>` : ''}</li>` : `<li><b>${esc(r.category)}</b> · ${esc(r.kind || '')} · v${esc(r.version || '')} · ${esc(fmtDateTime(r.at))}<br><span class="fine">${esc(String(r.answer || '').slice(0, 300))}</span>${r.question ? `<br><span class="fine"><b>Question:</b> ${esc(r.question)}</span>` : ''}${r.note ? `<br><b>Note:</b> ${esc(r.note)}` : ''}</li>`).join('') || '<li class="muted">No reports on the server yet.</li>'}</ul>` : ''}${l.length ? l.map(r => `<details class="airep"><summary><span class="chip st-${r.status}">${esc(r.status)}</span> ${esc(r.category)} · ${esc(r.kind)} · ${esc(fmtDateTime(r.at))}${repWasSent(r.id) ? ' · sent' : ''}</summary><p><b>Answer:</b> ${esc(r.answer.slice(0, 600))}</p>${r.context ? `<p class="fine"><b>Context:</b> ${esc(r.context)}</p>` : ''}${r.note ? `<p><b>Note:</b> ${esc(r.note)}</p>` : ''}<div class="row">${REP_STATUS.map(st => `<button class="btn ${st === r.status ? 'primary' : 'outline'} sm" data-devrep="${esc(r.id)}:${st}"${st === r.status ? ' aria-pressed="true"' : ''}>${st}</button>`).join('')}</div><ol class="fine audit">${r.audit.map(x => `<li>${esc(fmtDateTime(x.at))}: ${esc(x.by)} — ${esc(x.action)}</li>`).join('')}</ol></details>`).join('') : '<p class="muted">No AI answers have been reported.</p>'}`;
  } else if (tab === 'crash') {
    const c = crashes();
    body = `<button class="btn outline sm" data-action="devClearCrashes">Clear</button>${c.length ? c.slice().reverse().map(x => `<details><summary>${new Date(x.at).toLocaleString()} · ${esc(x.msg.slice(0, 80))}</summary>${pre(x.stack || x.msg)}</details>`).join('') : '<p class="muted">No crashes recorded.</p>'}`;
  } else if (tab === 'pack') body = ownerPackHTML();
  else if (tab === 'access') {
    const list = roleList();
    body = `<p class="fine">Give a Gmail a role. It is stored as a SHA-256 hash (the address is not kept) and syncs with your own settings. Roles are a client-side convenience, not security.</p>
<div class="code-acts"><input id="dev-role-email" class="input" type="email" placeholder="Gmail address" autocomplete="off"><select id="dev-role" class="input"><option value="codev">Co-developer</option><option value="tester">Beta tester</option><option value="friend">Complimentary Pro</option></select><button class="btn primary" data-action="devAddRole">Add</button></div>
<p class="fine"><b>Co-developer:</b> Developer panel (logs, errors, flags, build, crashes), no roles, keys or owner pack. <b>Beta tester:</b> early features and the Report shortcut, no developer data. <b>Complimentary Pro:</b> a free Pro grant (early features), no developer data.</p>
<ul class="sm-list">${list.map(r => `<li>${icon(r.role === 'codev' ? 'code' : 'flask', 14)} <code>${r.h.slice(0, 12)}…</code> <span class="chip">${esc(ROLES[r.role])}</span> <button class="btn outline sm danger" data-devrmrole="${r.h}">Remove</button></li>`).join('') || '<li class="muted">No roles yet.</li>'}</ul>
<p class="fine">To recognise them on their own devices, publish the hashes as <code>roles.json</code> next to the app (website root), then redeploy.</p><div class="code-acts"><button class="btn outline sm" data-action="devCopyRoles">${icon('download', 16)}Copy roles.json</button></div>`;
  } else {
    const added = addedOwners();
    body = `<p class="fine">Owners are recognised by a SHA-256 hash of their Google email; addresses are not stored. Added owners sync through your own Drive. Built-in owners are set in the code (docs/owner-mode.md).</p><ul class="sm-list">${OWNER_HASHES.map(h => `<li><code>${h.slice(0, 12)}…</code> <span class="chip">built-in</span></li>`).join('')}${added.map(h => `<li><code>${h.slice(0, 12)}…</code> <button class="link-btn danger" data-devrmowner="${h}">Remove</button></li>`).join('')}</ul><div class="code-acts"><input class="input" id="dev-owner" type="email" placeholder="Co-developer’s Gmail address" autocomplete="off"><button class="btn primary" data-action="devAddOwner">Add owner</button></div>`;
  }
  return `${backHead('Developer panel', ownerBadge())}<div class="view narrow dev"><p class="fine">${state.owner ? 'Owner' : 'Co-developer'} mode is a convenience, not security. Nothing here changes what the app may legally show.</p><div class="code-modes" role="tablist">${tabs.map(([k, l]) => `<button role="tab" class="chip-btn${tab === k ? ' is-on' : ''}" data-devtab="${k}">${l}</button>`).join('')}</div><section class="card">${body}</section></div>`;
}
