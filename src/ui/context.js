import { GROUPS, TAB_OF as NAV_TAB, ALL_VIEWS } from '../core/nav.js';
import { outline } from '../study/documents.js';
import { splitBlocks, extractMath, sanitizeSvg, mathHTML, cachedDiagram, hydrateDiagrams, ready as visualsReady } from '../study/visuals.js';
import { normalizeProfile } from '../exams/examprofile.js';
import {
  getDocuments, getAttempts, getSetting, setSetting, getCards, saveCards,
  getSessions, getPlans, getDays, bumpDay, getProfiles, getTraces, getStudyNotes
} from '../core/storage.js';
import { describeAI, isFreeLimit, SERVER_PRESETS } from '../ai/ai.js';
import { icon } from '../core/icons.js';
import { setStatusBar, storageEstimate } from '../core/platform.js';
import { normalizeTiming, activeMs, leftMs } from '../exams/timing.js';
import {
  isOwnerEmail, roleOf, can, recordRender, flags
} from '../cloud/devlog.js';
import { account } from '../cloud/cloud.js';
import { SOUNDS } from '../study/sound.js';
import { placeMusic } from '../study/music.js';
import { speak, stopSpeaking } from '../study/speech.js';
import { ageStatus } from '../cloud/age.js';
import { aiDecision } from '../ai/aigate.js';
import { safeBgUrl } from '../core/safeurl.js';
import { emptyProfile } from '../ai/tutor.js';
import { pctOf, dayKey, streaks, xpTotal, levelFor, errorEntries, weakTopics, recommend } from '../study/progress.js';
import { dueQueue, cardFromQuestion } from '../study/srs.js';
import { EXAM_MINUTES } from '../exams/engine.js';
import { PUBLIC_REPORT_EMAIL } from '../cloud/report.js';

/* global __APP_VERSION__ */
export const VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
export const BUILD_ID = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';

export const LITE = (() => {
  try {
    const o = localStorage.getItem('prvlar-lite');
    if (o === '1' || o === '0') return o === '1';
  } catch { /* storage blocked */ }
  const mem = navigator.deviceMemory || 0;
  const android = /Android/i.test(navigator.userAgent);
  return !!(navigator.connection?.saveData || (mem && mem < 4) || (android && mem && mem <= 4) || matchMedia?.('(prefers-reduced-transparency: reduce)').matches);
})();

export const app = document.querySelector('#app');
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const ACCEPT_BY = {
  pdf: '.pdf,application/pdf',
  docx: '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: '.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: '.txt,.md,text/plain,text/markdown',
  img: '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp'
};
export const ACCEPT = Object.values(ACCEPT_BY).join(',');
export const VIEWS = ALL_VIEWS;
export const TABS = GROUPS.map(g => ({ v: g.tab, label: g.label, icon: g.icon }));
export const SIDE = GROUPS.flatMap(g => [{ v: g.tab, label: g.label, icon: g.icon, head: true }, ...(g.links || []).filter(([v]) => !v.includes(':') && v !== g.tab).map(([v, ic, label]) => ({ v, label, icon: ic }))]);
export const TAB_OF = NAV_TAB;
export const SIDE_OF = new Proxy({}, { get: (_, v) => SIDE.some(x => x.v === v && !x.head) ? v : ({ section: 'study', smarty: 'smarty' })[v] || NAV_TAB[v] });
export const BACK = { study: 'library', section: 'study', results: 'more', notes: 'more', chat: 'more', settings: 'more', about: 'more', cards: 'more', errors: 'more', planner: 'more', focus: 'more', progress: 'more', examlab: 'test' };
export const logo = () => '<img class="brand-mark" src="./icons/icon-192.png" alt="" aria-hidden="true" width="64" height="64" decoding="async">';

// Mutable runtime registry for owner-pack hooks and cross-module callbacks (avoids circular TDZ issues).
export const ED_EMPTY = { group: () => '', labBtn: () => '', aboutTest: '', who: '', serverNote: '', defaultName: '', defaultStream: '', obAi: () => '', labTabs: [], labView: () => '', onClick: () => false, onChange: () => false, onBoot: () => {} };
export const ED = { ...ED_EMPTY };
export const EXTRA_EXAMS = [];
export const EXAM_ORDER = ['jee-main', 'jee-advanced', 'bitsat', 'gate', 'gate-cse', 'gate-ece', 'gate-ee', 'gate-me', 'gate-ce', 'gate-da', 'neet-ug', 'neet-pg', 'cuet-ug', 'cbse-12', 'upsc-prelims', 'upsc-csat', 'ssc-cgl', 'ssc-chsl', 'rrb-ntpc', 'ibps-po', 'sbi-po', 'ibps-clerk', 'sbi-clerk', 'nda-maths', 'nda-gat', 'clat-ug', 'cat', 'sat', 'gre', 'gmat', 'ielts', EXTRA_EXAMS[0]?.id];
export const EXAM_GROUPS = ['Engineering', 'Medical', 'University entrance', 'School boards', 'Civil services', 'Government jobs', 'Banking', 'Defence', 'Law', 'Management', 'International'];
export const SELF_HOSTED = ['omniroute'];
export const STREAMS = [['cs', 'Computer science / IT'], ['eng', 'Engineering (other)'], ['sci', 'Science'], ['com', 'Commerce / business'], ['arts', 'Arts / humanities'], ['school', 'School'], ['other', 'Other']];
export const UI_SIZES = [['s', 'Small', 0.9], ['m', 'Default', 1], ['l', 'Large', 1.15], ['xl', 'Extra large', 1.3]];
export const THEME_NAMES = { system: 'Device', light: 'Light', dark: 'Dark', aesthetic: 'Aesthetic', anime: 'Anime', glass: 'Glass' };
export const THEMES = ['system', 'light', 'dark', 'aesthetic', 'anime', 'glass', 'oldmoney', 'vintage', 'royal', 'royal-ivory'];
export const THEME_BAR = { light: ['#F4F4F6', false], dark: ['#0B0B10', true], aesthetic: ['#FFFBF7', false], anime: ['#E2F1FF', false], glass: ['#4F5FD8', true], royal: ['#3A0D12', true], 'royal-ivory': ['#F6EEDC', false] };
export const AI_NOTE = '<p class="ai-note fine" role="note">Smarty can make mistakes. Verify important information against your original documents.</p>';
export const PUBLIC_TEAM = [{ name: 'Prvlar team', role: 'Developers', course: 'Made for students of every age', tone: 'a' }];
export const STK = {
  star: '<svg viewBox="0 0 60 60" class="stk stk-star" aria-hidden="true"><circle cx="30" cy="30" r="22" fill="#E3B04B"/></svg>',
  seal: '<svg viewBox="0 0 64 64" class="stk stk-seal" aria-hidden="true"><circle cx="32" cy="32" r="26" fill="#8E2F36"/></svg>',
  stamp: '<svg viewBox="0 0 60 70" class="stk stk-stamp" aria-hidden="true"><rect x="6" y="6" width="48" height="58" rx="4" fill="#F6EBD3" stroke="#7E94A0" stroke-width="3"/></svg>',
  tape: '<svg viewBox="0 0 90 26" class="stk stk-tape" aria-hidden="true"><rect x="2" y="3" width="86" height="20" fill="#E6B7B0" opacity=".85"/></svg>',
  heart: '<svg viewBox="0 0 60 56" class="stk stk-heart" aria-hidden="true"><rect x="12" y="10" width="36" height="36" rx="10" fill="#C8644A"/></svg>'
};

export const runtime = {
  PACK_KEYS: new Set(),
  DEFAULT_AI: { mode: 'cloud', url: '', model: '' },
  DEFAULT_FB_ON: false,
  PACK_GLASS: '',
  BUILTIN: [...Object.values(import.meta.glob('../exams/*.json', { eager: true, import: 'default' })), ...EXTRA_EXAMS]
    .map(normalizeProfile)
    .sort((a, b) => EXAM_ORDER.indexOf(a.id) - EXAM_ORDER.indexOf(b.id)),
  TEAM: PUBLIC_TEAM,
  REPORT_EMAIL: PUBLIC_REPORT_EMAIL,
  REPORT_CSV: '',
  booted: false,
  drawerJustOpened: false
};

export const ui = {
  shellHTML: () => '',
  onboardingHTML: () => '',
  timeUpHTML: () => '',
  viewHTML: () => '',
  mountCodeEditor: () => {},
  mountStudyNotes: () => {},
  unmountStudyNotes: () => {},
  hydrateTopicFigures: async () => {},
  renderGuide: () => {},
  guide: null,
  actions: {},
  ownerPack: null,
  repSend: null,
  repRetry: null,
  syncOwnerPack: async () => ({ ok: false }),
  submit: async () => {},
  closeDrawer: () => {},
  updateTimer: () => {},
  toast: null
};

export const packMark = v => v && runtime.PACK_KEYS.has(v) ? ' <span class="pill pack-pill">from owner pack</span>' : '';

export const state = {
  update: { busy: '', error: '', release: null, status: '', dialog: false, progress: 0 },
  docs: [], doc: null, selected: 'root', view: 'home', key: '', remember: true, busy: '', error: '', notice: '',
  notes: {}, explain: {}, visited: {}, attempts: [], asks: {}, chats: {}, consent: {},
  questions: null, answers: {}, flags: new Set(), startedAt: 0, aiConsent: false, autoFailed: false, qIndex: 0, showGrid: false,
  result: null, review: null, showReview: false,
  examMeta: null, profiles: [], labTab: 'custom', lab: { name: '', pasted: '', papers: [], repeated: [] }, labStatus: '',
  ai: { ...runtime.DEFAULT_AI }, showKey: false, conn: null,
  zoom: 1, layout: 'auto', collapsed: new Set(), collapsedFor: null, animatedFor: null, lastDir: null,
  theme: 'system', studyTab: 'map', sectionTab: 'content', search: '', menu: false, dragging: false, storage: null,
  cards: [], sessions: [], plans: [], days: [], errLog: {}, fc: null, cardsOpen: null, errFilter: 'open', retry: null, planTab: 'exams',
  notifPerm: 'prompt', exactPerm: 'unsupported', speaking: null,
  goals: { dailyMinutes: 30, weeklyMinutes: 180, dailyCards: 20 },
  remind: { daily: false, time: '19:00', exams: true, todos: true },
  focusPrefs: { focus: 25, short: 5, long: 15, longEvery: 4, sound: 'off', volume: 0.5, autoNext: true },
  focusRun: { phase: 'idle', cycle: 0, running: false, endsAt: 0, left: null },
  reading: { size: 1, rate: 1 },
  // 0.10.0 Study Notes state
  studyNotes: [], notesTab: 'notes', notesQ: '', notesTag: 'All', noteId: null,
  scanTextModal: null, scanCamModal: null,
  // 0.10.0 Guide Mode launcher state
  guideDraft: '', guideMode: 'guide'
};

/* ---------- saved preferences ---------- */
export const readJSON = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch { return d; } };
export const writeJSON = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ } };

export function isExistingInstall() {
  try { return ['prvlar-entry', 'prvlar-onboarded', 'prvlar-visited', 'prvlar-name', 'prvlar-goals', 'prvlar-remember'].some(k => localStorage.getItem(k) != null); } catch { return false; }
}

export function loadPrefs() {
  const t = readJSON('prvlar-theme', null) ?? (isExistingInstall() ? 'system' : 'royal');
  state.theme = THEMES.includes(t) ? t : 'system';
  const num = (v, d, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
  const g = readJSON('prvlar-goals', {}) || {};
  state.goals = { dailyMinutes: num(g.dailyMinutes, 30, 5, 720), weeklyMinutes: num(g.weeklyMinutes, 180, 10, 5000), dailyCards: num(g.dailyCards, 20, 1, 500) };
  const r = readJSON('prvlar-remind', {}) || {};
  state.remind = { daily: !!r.daily, time: /^\d\d:\d\d$/.test(r.time || '') ? r.time : '19:00', exams: r.exams !== false, todos: r.todos !== false, weekly: !!r.weekly };
  const f = readJSON('prvlar-focus', {}) || {};
  state.focusPrefs = { focus: num(f.focus, 25, 1, 180), short: num(f.short, 5, 1, 60), long: num(f.long, 15, 1, 90), longEvery: num(f.longEvery, 4, 2, 12), sound: SOUNDS.some(x => x[0] === f.sound) ? f.sound : 'off', volume: num(f.volume, 0.5, 0, 1), autoNext: f.autoNext !== false, stopAtEnd: f.stopAtEnd !== false, sleep: num(f.sleep, 0, 0, 240), musicFollow: f.musicFollow !== false };
  const rd = readJSON('prvlar-reading', {}) || {};
  state.reading = { size: num(rd.size, 1, 0.8, 1.6), rate: num(rd.rate, 1, 0.5, 2) };
  const run = readJSON('prvlar-focus-run', null);
  if (run && ['idle', 'focus', 'short', 'long'].includes(run.phase)) state.focusRun = { ...state.focusRun, ...run };
}

{
  const v = readJSON('prvlar-ai', {});
  if (SERVER_PRESETS[v.mode] || v.mode === 'cloud') state.ai = { mode: v.mode, url: String(v.url || ''), model: String(v.model || ''), vision: !!v.vision };
  else if (SERVER_PRESETS.prvlar && !readJSON('prvlar-key', '')) state.ai = { mode: 'prvlar', url: '', model: '', vision: true };
  const fb = readJSON('prvlar-fallback', {}) || {};
  state.fb = { on: fb.on === undefined ? runtime.DEFAULT_FB_ON : fb.on === true, order: Array.isArray(fb.order) && fb.order.length === 3 ? fb.order : ['gemini', 'groq', 'custom'], gemini: String(fb.gemini || ''), groq: String(fb.groq || ''), url: String(fb.url || ''), key: String(fb.key || ''), model: String(fb.model || '') || 'auto' };
  const w = readJSON('prvlar-view', {});
  if (Number(w.zoom) >= 0.3 && Number(w.zoom) <= 2) state.zoom = Number(w.zoom);
  if (w.layout === 'vertical' || w.layout === 'horizontal') state.layout = w.layout;
  loadPrefs();
  state.remember = readJSON('prvlar-remember', true) !== false;
  if (state.remember) state.key = String(readJSON('prvlar-key', '') || '');
  state.notes = readJSON('prvlar-notes', {});
  state.visited = readJSON('prvlar-visited', {});
  state.lastStudied = readJSON('prvlar-last', {});
  state.nudgeHidden = readJSON('prvlar-nudge', {});
  state.timing = normalizeTiming(readJSON('prvlar-timing', null));
}

export const saveAi = () => writeJSON('prvlar-ai', state.ai);
export const userName = () => String(readJSON('prvlar-name', ED.defaultName) || '').trim().slice(0, 40);
export const userStream = () => readJSON('prvlar-stream', ED.defaultStream || '');
export function applyUiSize() { const z = (UI_SIZES.find(x => x[0] === readJSON('prvlar-uisize', 'm')) || UI_SIZES[1])[2]; document.documentElement.style.setProperty('--ui-zoom', String(z)); }
export const uiSizeSeg = () => `<div class="seg ui-size" role="radiogroup" aria-label="Text size">${UI_SIZES.map(([v, l]) => `<button role="radio" class="seg-btn${readJSON('prvlar-uisize', 'm') === v ? ' is-on' : ''}" data-uisize="${v}" aria-checked="${readJSON('prvlar-uisize', 'm') === v}">${l}</button>`).join('')}</div>`;
export const saveView = () => writeJSON('prvlar-view', { zoom: state.zoom, layout: state.layout });
export const persistNotes = () => writeJSON('prvlar-notes', state.notes);
export const saveKey = () => { if (runtime.PACK_KEYS.has(state.key.trim())) return; if (state.remember && state.key.trim()) writeJSON('prvlar-key', state.key.trim()); else { try { localStorage.removeItem('prvlar-key'); } catch { /* ignore */ } } };

/* ---------- AI configuration ---------- */
export const usingServer = () => state.ai.mode !== 'cloud';
export const preset = () => SERVER_PRESETS[state.ai.mode] || SERVER_PRESETS.custom;
export const aiAvailable = () => usingServer() ? !!(state.ai.url.trim() || preset().url) : !!state.key.trim();
export const deviceId = () => { let d = readJSON('prvlar-device', ''); if (!/^[0-9a-f-]{36}$/.test(d)) { d = crypto.randomUUID(); writeJSON('prvlar-device', d); } return d; };
export const primaryConfig = () => state.ai.mode === 'prvlar' && SERVER_PRESETS.prvlar
  ? { key: 'device-' + deviceId(), server: { url: SERVER_PRESETS.prvlar.url, model: 'auto', free: true } }
  : usingServer()
    ? { key: state.key.trim(), server: { url: state.ai.url.trim() || preset().url, model: state.ai.model.trim() || preset().model, vision: !!state.ai.vision } }
    : state.key.trim();

export function fallbackChain() {
  const f = state.fb, k = state.key.trim(), out = [primaryConfig()];
  for (const id of f.order) {
    const c = id === 'gemini' ? (f.gemini.trim() || (k.startsWith('AIza') ? k : '')) : id === 'groq' ? (f.groq.trim() || (k.startsWith('gsk_') ? k : ''))
      : f.url.trim() ? { key: f.key.trim(), server: { url: f.url.trim(), model: f.model.trim() || 'auto' } } : '';
    if (c && !out.some(x => JSON.stringify(x) === JSON.stringify(c))) out.push(c);
  }
  return out.filter(x => typeof x === 'string' ? x : x.server.url);
}
export const aiConfig = () => state.fb?.on ? { chain: fallbackChain() } : primaryConfig();
export const saveFb = () => { const f = { ...state.fb }; for (const k of ['gemini', 'groq', 'url', 'key']) if (runtime.PACK_KEYS.has(f[k])) f[k] = ''; writeJSON('prvlar-fallback', state.remember ? f : { ...f, gemini: '', groq: '', key: '' }); };

export function requireAdult(what, onConfirm = null) {
  if (ageStatus() === 'adult') return true;
  state.ageAsk = { what, onConfirm };
  render();
  setTimeout(() => document.getElementById('age-ok')?.focus(), 30);
  throw Error(`Confirm your age to ${what}.`);
}
export const localAi = () => usingServer() && /^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(state.ai?.url || '');
export function aiAllowedQuiet() { return aiDecision({ local: localAi(), age: ageStatus(), consent: localStorage.getItem('prvlar-ai-consent') === '1' }) === 'ok'; }
export function aiConsentOk() {
  if (localAi()) return true;
  requireAdult('use online AI');
  if (localStorage.getItem('prvlar-ai-consent') === '1') return true;
  if (!confirm('Allow online AI? Parts of your documents and questions are sent to the AI service you chose to answer them. Everything else stays on this device.')) return false;
  localStorage.setItem('prvlar-ai-consent', '1');
  return true;
}
export function requireAi(what) {
  if (usingServer()) { if (!aiAvailable()) throw Error('Enter your AI server address in Settings.'); if (!aiConsentOk()) throw Error('Online AI was not allowed. You can allow it in Settings › Data and backup.'); return aiConfig(); }
  if (!state.key.trim()) throw Error(`Add an AI key in Settings to ${what}. Free keys from supported AI providers work.`);
  if (!navigator.onLine) throw Error('You are offline. This needs an internet connection.');
  if (!aiConsentOk()) throw Error('Online AI was not allowed. You can allow it in Settings › Data and backup.');
  return aiConfig();
}
export const aiName = () => aiAvailable() ? describeAI(aiConfig()) : '';
export function consentFor(doc) {
  if (state.consent[doc.id]) return true;
  const ok = confirm(`Send text from “${docTitle(doc)}” to ${aiName() || 'Smarty'} to answer your questions? You’ll be asked again next time you open the app.`);
  if (ok) state.consent[doc.id] = true;
  return ok;
}

/* ---------- exam profiles ---------- */
export const allProfiles = () => [...runtime.BUILTIN, ...(state.profiles || [])];
export const pick = () => ({ id: 'standard', level: 0, size: 20, ...(readJSON('prvlar-exam-pick', {}) || {}) });
export const pickedProfile = () => { const id = pick().id; return id === 'standard' ? null : allProfiles().find(p => p.id === id) || null; };
export const examMinutes = () => state.examMeta && 'minutes' in state.examMeta ? Number(state.examMeta.minutes) || 0 : EXAM_MINUTES;

/* ---------- small helpers ---------- */
export const current = () => state.docs.find(d => d.id === state.doc) || null;
export const docById = id => state.docs.find(d => d.id === id) || null;
export const curDoc = () => (state.doc && docById(state.doc)) || state.docs[0] || null;
export const noteKey = (id, docId = state.doc) => `${docId}::${id}`;
export const explainKey = (docId, nodeId) => `explain::${docId}::${nodeId}`;
export const askKey = (docId, nodeId) => `ask::${docId}::${nodeId}`;
export const shown = () => state.review || state.result;
export const examLive = () => !!(state.questions && !state.result);
export const timeLeft = () => examMinutes() ? leftMs(state.startedAt, examMinutes(), Date.now(), state.pauses || []) : activeMs(state.startedAt, Date.now(), state.pauses || []);
export const isPaused = () => (state.pauses || []).some(p => p.to == null);
export const saveTiming = () => { state.timing = normalizeTiming(state.timing); writeJSON('prvlar-timing', state.timing); };
export const fmtTime = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
export const fmtDate = ts => new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
export const fmtDateTime = ts => new Date(ts).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const fmtBytes = n => n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n >= 1e6 ? Math.round(n / 1e6) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB';
export const fmtMin = m => { m = Math.round(m || 0); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ' ' + (m % 60) + ' min' : ''}`; };
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const extOf = name => (String(name).split('.').pop() || '').toLowerCase();
export const typeOf = name => ({ pdf: 'pdf', docx: 'docx', pptx: 'pptx' })[extOf(name)] || 'txt';
export const fileTitle = d => String(d?.name || '').replace(/\.(pdf|docx|pptx|txt|md)$/i, '');
export const docTitle = d => { if (!Array.isArray(d?.sections)) return fileTitle(d); const top = outline(d).filter(n => n.parent === 'root'); return top.length === 1 && top[0].title ? top[0].title : fileTitle(d); };
export const titleOf = id => { const d = docById(id); return d ? docTitle(d) : 'Cards without a document'; };
export const docOptions = (sel, none = 'No document') => `<option value="">${esc(none)}</option>${state.docs.map(d => `<option value="${esc(d.id)}"${d.id === sel ? ' selected' : ''}>${esc(docTitle(d))}</option>`).join('')}`;
export const byPage = d => (d.sections || []).length > 0 && d.sections.every(s => /^(Page|Slide) \d+/.test(s.ref || ''));
export const unitOf = d => d.mapBy === 'ai' ? 'topic' : byPage(d) ? ({ pdf: 'page', pptx: 'slide' })[extOf(d.name)] || 'section' : 'section';
export const unitCount = d => (d.sections || []).filter(s => s && s.text).length;
export const answered = q => state.answers[q.id] !== undefined && String(state.answers[q.id]).trim() !== '';
export const reducedMotion = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
export const isWide = () => window.innerWidth >= 960;
export const withoutTitle = (text, title) => {
  const lines = String(text).split('\n'), first = (lines[0] || '').replace(/\s+/g, ' ').trim().toLowerCase(), t = String(title || '').replace(/\s+/g, ' ').trim().toLowerCase();
  return lines.length > 1 && t && first === t ? lines.slice(1).join('\n').trim() : text;
};
export const reflow = t => String(t).replace(/([^\n.:;!?])\n(?=[a-z(])/g, '$1 ');
export const paras = t => esc(t).split(/\n{2,}/).map(p => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
export const docAttempts = id => state.attempts.filter(a => a.documentId === id);
export const attemptTitle = a => { const d = state.docs.find(x => x.id === a.documentId); return d ? docTitle(d) : fileTitle({ name: a.documentName || 'Document' }); };
export const studyable = d => outline(d).filter(n => n.id !== 'root' && n.text);
export const studied = d => { const seen = new Set(state.visited[d.id] || []); return studyable(d).filter(n => seen.has(n.id)).length; };
export const pct = (a, b) => b ? Math.round(100 * a / b) : 0;
export const today = () => dayKey();
export const minutesOn = day => state.sessions.filter(s => s.day === day).reduce((t, s) => t + (s.minutes || 0), 0);
export const dayRow = day => state.days.find(d => d.day === day) || {};
export const totalMinutes = () => state.sessions.reduce((t, s) => t + (s.minutes || 0), 0);
export const totalReviews = () => state.days.reduce((t, d) => t + (d.reviews || 0), 0);
export const sectionsStudied = () => Object.values(state.visited).reduce((t, l) => t + (Array.isArray(l) ? l.length : 0), 0);
export const fixedCount = () => Object.values(state.errLog).filter(e => e && e.fixed).length;
export const autoCards = () => readJSON('prvlar-autocards', true) !== false;
export const docsOnly = () => readJSON('prvlar-docs-only', false) === true;
export const docsOnlyToggle = () => `<label class="toggle-row compact"><span><b>Only use my documents</b><span>Off: answers from your documents first, then general knowledge (marked).</span></span><input type="checkbox" id="docsonly"${docsOnly() ? ' checked' : ''}><span class="switch${docsOnly() ? ' is-on' : ''}" aria-hidden="true"><span></span></span></label>`;
export const seg = (name, cur, items) => `<div class="seg" role="tablist">${items.map(([v, label, ic]) => `<button role="tab" class="seg-btn${cur === v ? ' is-on' : ''}" data-${name}="${v}" aria-selected="${cur === v}">${ic ? icon(ic, 17) : ''}${label}</button>`).join('')}</div>`;
export const masteryBar = t => `<li class="sm-topic"><span>${esc(t.name)}</span><span class="sm-bar" aria-label="${Math.round(t.mastery * 100)}% mastery"><i style="width:${Math.round(t.mastery * 100)}%"></i></span><b>${Math.round(t.mastery * 100)}%</b></li>`;

export function markVisited(docId, id) {
  const list = state.visited[docId] || (state.visited[docId] = []);
  if (!list.includes(id)) { list.push(id); writeJSON('prvlar-visited', state.visited); bumpDay(dayKey(), { sections: 1 }).then(async () => { state.days = await getDays(); }).catch(() => {}); }
  const now = Date.now();
  if (now - (state.lastStudied[docId] || 0) > 60000) { state.lastStudied[docId] = now; writeJSON('prvlar-last', state.lastStudied); }
}

export const fmtDay = ts => {
  const day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(new Date()) - day(new Date(ts))) / 864e5);
  return diff <= 0 ? 'Today' : diff === 1 ? 'Yesterday' : fmtDate(ts);
};
export const typeLabel = d => ({ pdf: 'PDF', docx: 'Word', pptx: 'PowerPoint' })[typeOf(d.name)] || (extOf(d.name) === 'md' ? 'Markdown' : 'Text');
export const btnIcon = (action, label, name, cls = 'icon-btn') => `<button class="${cls}" data-action="${action}" aria-label="${esc(label)}" title="${esc(label)}">${icon(name, 20)}</button>`;
export const brandHead = (title = 'Prvlar') => `<header class="ph ph-brand"><span class="brand">${logo()}<span class="wordmark">${esc(title)}</span></span><button class="icon-btn round" data-view="settings" aria-label="Settings">${icon('settings', 21)}</button></header>`;
export const backHead = (title, acts = '', center = false) => `<header class="ph ph-back${center ? ' is-center' : ''}"><button class="icon-btn" data-action="back" aria-label="Back">${icon('back', 22)}</button><h1 class="ph-title">${esc(title)}</h1><div class="ph-actions">${acts}</div></header>`;

export const fileGlyph = t => ({
  pdf: '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M6 2.5h8.5L19.5 7.5V20a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 20V4A1.5 1.5 0 0 1 6 2.5z" fill="#fff" stroke="#E5484D" stroke-width="1.6"/><path d="M14.5 2.5V7.5h5" fill="none" stroke="#E5484D" stroke-width="1.6"/><rect x="7" y="11" width="10" height="7" rx="1.5" fill="#E5484D"/><path d="M8.6 16.4v-3.8h1.2a1.1 1.1 0 0 1 0 2.2H8.6" fill="none" stroke="#fff" stroke-width="1"/></svg>',
  docx: '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" fill="#2F6BFF"/><path d="M7 8.5l1.6 7 2-5.6h.8l2 5.6 1.6-7" fill="none" stroke="#fff" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>',
  pptx: '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" fill="#F05A28"/><path d="M9.5 16.5v-9h3a2.6 2.6 0 0 1 0 5.2h-3" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  txt: '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M6 2.5h8.5L19.5 7.5V20a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 20V4A1.5 1.5 0 0 1 6 2.5z" fill="#EEF2FB" stroke="#6E7FA8" stroke-width="1.6"/><path d="M8 11h8M8 14h8M8 17h5" stroke="#6E7FA8" stroke-width="1.6" stroke-linecap="round"/></svg>'
})[t] || '';
export const importBtn = (cls, label, accept = ACCEPT) => `<label class="${cls} file-btn">${icon('plus', 20)}<span>${label}</span><input type="file" data-import multiple accept="${accept}" aria-label="${label}"></label>`;
export const fileTile = (t, label) => `<label class="ftile file-btn"><span class="ftile-icon">${fileGlyph(t)}</span><span>${label}</span><input type="file" data-import multiple accept="${ACCEPT_BY[t]}" aria-label="Import ${label}"></label>`;
export const fileTiles = () => `<div class="ftiles">${fileTile('pdf', 'PDF')}${fileTile('docx', 'Word')}${fileTile('pptx', 'PowerPoint')}${fileTile('txt', 'Text')}</div>`;
export const docPicker = () => state.docs.length > 1 ? `<label class="doc-pick"><span class="sr-only">Document</span>${icon('file', 18)}<select class="input select" id="docpick">${state.docs.map(d => `<option value="${esc(d.id)}"${d.id === state.doc ? ' selected' : ''}>${esc(docTitle(d))}</option>`).join('')}</select></label>` : '';
export const noDocs = what => `<div class="empty card">${icon('library', 34)}<h2>Import a document first</h2><p>${esc(what)}</p><button class="btn primary" data-view="library">${icon('upload', 18)}Go to documents</button></div>`;
export function noDoc(view) {
  const why = { study: 'Import a document to see its study map.', test: 'Tests are written from one of your documents.', chat: 'Import a document, then ask the AI anything about it.' }[view] || 'Import a document to start.';
  return `${brandHead()}<section class="view narrow"><div class="empty card">${icon('file', 34)}<h2>No document yet</h2><p>${why}</p>${importBtn('btn primary', 'Import a document')}</div></section>`;
}

export function fmtAnswer(text, doc) {
  return splitBlocks(text).map(p => p.type === 'mermaid'
    ? (cachedDiagram(p.body) ? `<div class="mmd is-drawn" data-mmd="${encodeURIComponent(p.body)}" data-done="1">${cachedDiagram(p.body)}</div>` : `<div class="mmd" data-mmd="${encodeURIComponent(p.body)}"><span class="spin"></span> Drawing diagram…</div>`)
    : p.type === 'svg' ? (visualsReady() ? `<div class="ai-svg">${sanitizeSvg(p.body)}</div>` : '<div class="ai-svg"><span class="spin"></span></div>')
    : fmtText(p.body, doc)).join('');
}
export function fmtText(raw, doc) {
  const { text, math } = extractMath(raw);
  return fmtPlain(text, doc).replace(/\u0001(\d+)\u0001/g, (_, i) => { const m = math[i]; return visualsReady() ? mathHTML(m.tex, m.display) || `<code>${esc(m.tex)}</code>` : `<code>${esc(m.tex)}</code>`; });
}
export function fmtPlain(text, doc) {
  const nodes = doc ? outline(doc) : [];
  const cite = s => { const n = nodes.find(x => x.id !== 'root' && (x.title.toLowerCase() === s.toLowerCase() || String(x.source).toLowerCase() === s.toLowerCase())); return n ? `<button class="cite" data-node="${esc(n.id)}">${s}</button>` : `<span class="cite">${s}</span>`; };
  return esc(text).split(/\n{2,}/).map(block => {
    const lines = block.split('\n');
    const html = lines.every(l => /^\s*([-•*]|\d+\.)\s+/.test(l))
      ? `<ul>${lines.map(l => `<li>${l.replace(/^\s*([-•*]|\d+\.)\s+/, '')}</li>`).join('')}</ul>`
      : `<p>${lines.join('<br>')}</p>`;
    return html.replace(/\*\*([^*]{1,200})\*\*/g, '<strong>$1</strong>').replace(/\[([^\]\n]{1,80})\]/g, (_, s) => cite(s));
  }).join('');
}

/* ---------- theme & reading ---------- */
export function isDark() {
  if (THEME_BAR[state.theme]) return THEME_BAR[state.theme][1];
  try { return matchMedia('(prefers-color-scheme: dark)').matches; } catch { return false; }
}
export function applyGlassBg() {
  const v = state.glassBg, root = document.documentElement;
  if (v === 'none') root.style.setProperty('--glass-photo', 'linear-gradient(160deg, #6f8f7b, #2f4a3c)');
  else if (safeBgUrl(v)) root.style.setProperty('--glass-photo', `url("${safeBgUrl(v)}")`);
  else if (safeBgUrl(runtime.PACK_GLASS)) root.style.setProperty('--glass-photo', `url("${safeBgUrl(runtime.PACK_GLASS)}")`);
  else root.style.removeProperty('--glass-photo');
}
export async function pickGlassBg(file) {
  if (!file || !/^image\//.test(file.type)) throw Error('Choose a picture (JPG, PNG or WebP).');
  const img = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  state.glassBg = c.toDataURL('image/jpeg', 0.82); await setSetting('glass-bg', state.glassBg); applyGlassBg(); render();
}
export function applyTheme() {
  const root = document.documentElement, t = state.theme;
  root.setAttribute('data-theme', t !== 'system' && THEMES.includes(t) ? t : isDark() ? 'dark' : 'light');
  const dark = isDark(), bar = THEME_BAR[t] ? THEME_BAR[t][0] : THEME_BAR[dark ? 'dark' : 'light'][0];
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.setAttribute('content', bar));
  setStatusBar(dark, bar);
}
export const applyReading = () => { document.documentElement.style.setProperty('--fs', String(state.reading.size)); };
export async function toggleSpeak(text, id) {
  if (state.speaking === id) { state.speaking = null; await stopSpeaking(); return render(); }
  state.speaking = id; render();
  speak(text, { rate: state.reading.rate }, () => { state.speaking = null; render(); }).catch(e => { state.speaking = null; fail(e); });
}
export function stopReading() { if (state.speaking) { state.speaking = null; stopSpeaking(); } }

/* ---------- exam draft ---------- */
export const draftKey = id => 'prvlar-exam-' + id;
export function saveDraft() {
  if (!state.doc || !state.questions) return;
  try { sessionStorage.setItem(draftKey(state.doc), JSON.stringify({ pauses: state.pauses || [], qTimes: state.qTimes || {}, warned: state.warned || [], questions: state.questions, answers: state.answers, startedAt: state.startedAt, flags: [...state.flags], qIndex: state.qIndex, examMeta: state.examMeta })); } catch { /* ignore */ }
}
export function restoreDraft() {
  if (!state.doc) return false;
  try {
    const d = JSON.parse(sessionStorage.getItem(draftKey(state.doc)) || 'null');
    if (!d || !Array.isArray(d.questions) || !d.questions.length) return false;
    Object.assign(state, { pauses: d.pauses || [], qTimes: d.qTimes || {}, warned: d.warned || [], questions: d.questions, answers: d.answers || {}, startedAt: d.startedAt, flags: new Set(d.flags || []), qIndex: Math.min(d.qIndex || 0, d.questions.length - 1), examMeta: d.examMeta || null, result: null, aiConsent: false, autoFailed: false });
    return true;
  } catch { return false; }
}

/* ---------- stats & study data ---------- */
export function activeDays() {
  const set = new Set();
  for (const s of state.sessions) if (s.minutes > 0) set.add(s.day);
  for (const d of state.days) if (d.reviews || d.sections || d.fixed) set.add(d.day);
  for (const a of state.attempts) set.add(dayKey(a.submittedAt));
  return set;
}
export function progressStats() {
  const st = streaks(activeDays(), today()), minutes = totalMinutes(), reviews = totalReviews(), sections = sectionsStudied();
  const xp = xpTotal({ minutes, reviews, sections, tests: state.attempts.map(pctOf) });
  return { ...st, minutes, reviews, sections, xp, lvl: levelFor(xp), tests: state.attempts.length, bestPercent: Math.max(0, ...state.attempts.map(pctOf)), fixed: fixedCount() };
}
export const dueCount = (docId = null) => dueQueue(state.cards, { documentId: docId, limit: 1e6, newLimit: state.goals.dailyCards || 20 }).length;
export function dueByDoc() { const m = {}; for (const c of dueQueue(state.cards, { limit: 1e6, newLimit: 1e6 })) { const k = c.documentId || ''; m[k] = (m[k] || 0) + 1; } return m; }
export const openErrors = () => errorEntries(state.attempts).filter(e => !state.errLog[e.key]?.fixed);
export function weakAll() { return state.docs.flatMap(d => weakTopics(state.attempts, d).map(w => ({ ...w, docId: d.id }))).sort((a, b) => a.percent - b.percent); }
export function recommendations() {
  return recommend({
    dueByDoc: dueByDoc(), weak: weakAll(), openErrors: openErrors().length, today: today(), docTitle: titleOf,
    unstudied: state.docs.map(d => ({ docId: d.id, left: studyable(d).length - studied(d) })),
    exams: state.plans.filter(p => p.kind === 'exam')
  });
}
export function nodeForSource(doc, source) {
  if (!doc || !source) return null;
  const src = String(source).toLowerCase();
  const hits = outline(doc).filter(n => n.id !== 'root' && n.source && src.includes(String(n.source).toLowerCase())).sort((a, b) => String(b.source).length - String(a.source).length);
  return hits[0] || null;
}
export function nodeForTopic(doc, topic) {
  const t = String(topic || '').toLowerCase();
  return outline(doc).find(n => n.id !== 'root' && n.title.toLowerCase().includes(t)) || null;
}
export async function addCards(list) {
  const have = new Set(state.cards.map(c => c.id)), fresh = list.filter(c => !have.has(c.id));
  if (!fresh.length) return 0;
  await saveCards(fresh);
  state.cards = [...state.cards, ...fresh];
  return fresh.length;
}
export async function mistakeCards(attempt) {
  if (!autoCards()) return 0;
  const grades = new Map((attempt.grades || []).map(g => [g.id, g])), made = new Set(attempt.cardsMade || []), doc = docById(attempt.documentId);
  const wrong = (attempt.questions || []).filter(q => { const g = grades.get(q.id); return g && g.method !== 'self assessment pending' && g.awarded < q.marks && (q.type === 'mcq' || g.awarded <= q.marks / 2) && !made.has(q.id); });
  if (!wrong.length) return 0;
  const n = await addCards(wrong.map(q => cardFromQuestion(q, attempt, nodeForSource(doc, q.source)?.id || null)));
  attempt.cardsMade = [...made, ...wrong.map(q => q.id)];
  const { saveAttempt } = await import('../core/storage.js');
  await saveAttempt(attempt);
  return n;
}

export async function reloadStudyData() {
  [state.cards, state.sessions, state.plans, state.days] = await Promise.all([getCards(), getSessions(), getPlans(), getDays()]);
  state.errLog = (await getSetting('errorlog')) || {};
  state.profiles = await getProfiles().catch(() => []);
  state.traces = await getTraces().catch(() => []);
  state.studyNotes = await getStudyNotes().catch(() => []);
  state.glassBg = (await getSetting('glass-bg').catch(() => '')) || '';
  applyGlassBg();
  state.learner = (await getSetting('learner-profile')) || emptyProfile();
}
export function preloadBootFonts(timeoutMs = 900) {
  const fonts = globalThis.document?.fonts;
  if (!fonts) return Promise.resolve();
  const loads = typeof fonts.load === 'function'
    ? ['400 16px Inter', '600 28px "Playfair Display"', '400 28px "Prvlar Script"'].map(f => fonts.load(f).catch(() => null))
    : [];
  const wait = fonts.ready ? [fonts.ready.catch(() => null)] : [];
  return Promise.race([Promise.all([...loads, ...wait]), new Promise(r => setTimeout(r, timeoutMs))]).then(() => {});
}
export async function refresh({ deferRender = false } = {}) {
  [state.docs, state.attempts] = await Promise.all([getDocuments(), getAttempts(), reloadStudyData()]);
  if (!state.docs.some(d => d.id === state.doc)) { state.doc = state.docs[0]?.id || null; state.selected = 'root'; }
  if (!deferRender) render();
  updateStorage();
}
export async function reloadAll() {
  state.notes = readJSON('prvlar-notes', {});
  state.visited = readJSON('prvlar-visited', {});
  loadPrefs(); applyTheme(); applyReading(); applyUiSize();
  await refresh();
  state.learner = (await getSetting('learner-profile').catch(() => null)) || state.learner;
  state.traces = await getTraces().catch(() => state.traces);
}

/* ---------- owner & role helpers ---------- */
let PUBLISHED_ROLES = null;
export async function publishedRoles() { if (PUBLISHED_ROLES) return PUBLISHED_ROLES; try { const r = await fetch('./roles.json', { cache: 'no-cache' }); PUBLISHED_ROLES = r.ok ? await r.json() : []; } catch { PUBLISHED_ROLES = []; } return PUBLISHED_ROLES; }
export const canDo = what => can(state.owner ? 'owner' : state.role, what);
export const ownerBadge = () => state.owner ? `<span class="chip owner-badge" title="Owner mode: developer tools are unlocked">${icon('shield', 13)} Owner</span>`
  : state.role === 'codev' ? `<span class="chip owner-badge role-codev" title="Co-developer: Developer panel unlocked">${icon('code', 13)} Co-dev</span>`
  : state.role === 'friend' ? `<span class="chip owner-badge role-tester" title="Complimentary Pro">${icon('flask', 13)} Pro</span>`
  : state.role === 'tester' ? `<span class="chip owner-badge role-tester" title="Beta tester: early features unlocked">${icon('flask', 13)} Tester</span>` : '';

export async function refreshOwner({ afterSignIn = false } = {}) {
  const a = account();
  const was = state.owner + '|' + state.role;
  state.owner = !!(a?.email && await isOwnerEmail(a.email).catch(() => false));
  state.role = state.owner ? 'owner' : (a?.email ? await roleOf(a.email, localStorage, await publishedRoles()).catch(() => null) : null);
  if (afterSignIn && !was.startsWith('true') && (state.role === 'codev' || state.role === 'tester' || state.role === 'friend')) {
    toast(state.role === 'codev' ? 'Co-developer mode on: Developer panel unlocked.' : state.role === 'friend' ? 'Complimentary Pro is on.' : 'Beta tester mode on: early features are in More › Beta features.', 'ok');
  }
  if (was !== state.owner + '|' + state.role) render();
  let r = await ui.syncOwnerPack();
  if (afterSignIn && state.owner && r?.reason === 'locked') {
    const pass = prompt('Owner pack passphrase (asked once on this device)');
    if (pass) { r = await ui.syncOwnerPack({ passphrase: pass, interactive: true }); if (r?.error) toast(r.error, 'error'); }
  }
  if (afterSignIn && state.owner && ui.ownerPack?.isActive()) toast('Owner mode on, AI ready', 'ok');
  else if (afterSignIn && state.owner && r?.reason === 'missing') toast('Owner mode on. No owner pack found: import it in the Developer panel.', 'warn');
}

/* ---------- storage indicator ---------- */
export function storageCardHTML() {
  const s = state.storage;
  return `<div class="storage-card"><div class="storage-row"><span>Storage</span><span>${s ? `${fmtBytes(s.used)} of ${fmtBytes(s.quota)}` : 'On this device'}</span></div><div class="meter"><span style="width:${s ? Math.max(2, Math.min(100, pct(s.used, s.quota))) : 2}%"></span></div></div>`;
}
export function updateStorage() {
  storageEstimate().then(s => { if (!s) return; state.storage = s; const el = document.querySelector('.storage-card'); if (el) el.outerHTML = storageCardHTML(); });
}

/* ---------- notifications, navigation & rendering ---------- */
export const toast = (msg, kind = 'ok') => {
  if (isFreeLimit(msg)) {
    state.freeLimit = true;
    msg = 'You’ve used today’s free Prvlar AI messages. Add your own free AI key (takes a minute) to keep going, or come back tomorrow.';
    kind = 'warn';
  }
  if (kind === 'error') state.error = msg; else state.notice = msg;
  render();
};
export function fail(e) {
  state.busy = '';
  if (isFreeLimit(e)) { toast(e?.message || String(e)); return; }
  state.error = e?.message || String(e);
  render();
}
export const run = fn => { Promise.resolve().then(fn).catch(fail); };

export function go(view, { push = true, keep = false } = {}) {
  if (!VIEWS.includes(view)) return;
  if (view !== 'test') state.review = null;
  if (view !== 'cards') state.fc = null;
  if (view !== 'section' || state.view !== 'section') stopReading();
  if (view !== 'errors') state.retry = null;
  if (state.view === 'notes' && view !== 'notes') ui.unmountStudyNotes();
  Object.assign(state, { view, menu: false, showGrid: false, drawer: false });
  if (!keep) Object.assign(state, { error: '', notice: '' });
  if (push && location.hash !== '#' + view) location.hash = view;
  render();
  window.scrollTo(0, 0);
}
export function goBack() {
  if (state.view === 'test' && shown()) { if (state.review) return go('results'); return ui.actions.reset(); }
  const to = BACK[state.view] || 'home';
  go(to);
}
export function selectDoc(id) {
  if (state.doc === id) return;
  Object.assign(state, { doc: id, selected: 'root', questions: null, answers: {}, flags: new Set(), qIndex: 0, result: null, review: null, showReview: false, conn: null, studyTab: 'map' });
  restoreDraft();
}
export function openSection(id, tab = 'content') {
  if (id !== state.selected) { state.askDraft = ''; stopReading(); }
  state.selected = id;
  state.sectionTab = tab;
  go('section');
}
export function refreshProgress() {
  const qs = state.questions; if (!qs) return;
  const done = qs.filter(answered).length;
  const c = document.getElementById('answered-count'); if (c) c.textContent = `${done} of ${qs.length} answered`;
  const f = document.getElementById('qbar-fill'); if (f) f.style.width = pct(done, qs.length) + '%';
}

let noticeTimer = null, noticeShown = '';
const SCROLLERS = ['#chartwrap', '.thread', '.section-side .ask'];

export function render() {
  if (state.error && isFreeLimit(state.error)) {
    state.freeLimit = true;
    state.error = '';
    state.notice = 'You’ve used today’s free Prvlar AI messages. Add your own free AI key (takes a minute) to keep going, or come back tomorrow.';
  }
  const t0 = performance.now();
  const before = SCROLLERS.map(sel => {
    const el = document.querySelector(sel);
    return el ? { top: el.scrollTop, left: el.scrollLeft, end: el.scrollHeight - el.scrollTop - el.clientHeight < 40 } : null;
  });
  ui.unmountStudyNotes();
  app.innerHTML = ui.shellHTML() + ui.onboardingHTML() + ui.timeUpHTML();
  if (app.querySelector('[data-mmd]:not([data-done])')) hydrateDiagrams(app).catch(() => {});
  if (app.querySelector('.topic-fig-slot[data-figkey]:not([data-loading])')) ui.hydrateTopicFigures(app).catch(() => {});
  if (state.view === 'code') ui.mountCodeEditor();
  if (state.view === 'notes') ui.mountStudyNotes(app);
  placeMusic();
  recordRender(performance.now() - t0);
  SCROLLERS.forEach((sel, i) => {
    const el = document.querySelector(sel), was = before[i];
    if (!el) return;
    if (sel === '#chartwrap') { if (was) { el.scrollLeft = was.left; el.scrollTop = was.top; } }
    else el.scrollTop = !was || was.end ? el.scrollHeight : was.top;
  });
  const anim = document.querySelector('.flowchart.fc-anim');
  if (anim) setTimeout(() => anim.classList.remove('fc-anim'), 2200);
  if (state.notice && state.notice !== noticeShown) {
    noticeShown = state.notice; clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { if (state.notice === noticeShown) { state.notice = ''; noticeShown = ''; document.querySelector('.toast.ok')?.remove(); } }, 5000);
  }
  ui.updateTimer();
  if (state.drawer && (runtime.drawerJustOpened || !document.activeElement?.closest?.('.drawer'))) {
    runtime.drawerJustOpened = false;
    document.getElementById('drawerq')?.focus();
  }
  ui.renderGuide();
  ui.guide?.onDomUpdated?.();
}

export const isDevFlagOn = k => !!flags()[k];
