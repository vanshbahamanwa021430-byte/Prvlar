import NOTICES from '../../THIRD_PARTY_NOTICES.md?raw';
import { GROUPS } from '../core/nav.js';
import { parseFile } from '../study/documents.js';
import { icon, smartyAvatarSVG } from '../core/icons.js';
import { uuid } from '../core/platform.js';
import { drawerHTML, edgeSwipe } from '../core/drawer.js';
import { account } from '../cloud/cloud.js';
import { saveDocument, getDocuments, savePlan } from '../core/storage.js';
import { newCard } from '../study/srs.js';
import { dayStart } from '../study/progress.js';
import { addDay as planAddDay } from '../study/countdown.js';
import { smartyJson } from '../ai/ai.js';
import { routeSmartyRequest, classifyIntent } from '../ai/router.js';
import { ROUTES, crisisHelplineReply, safetyBlockReply, securityBlockReply } from '../ai/safety.js';
import { ACTIONS as SM_EV_ACTIONS, screenContext, actionPrompt, parseCards, parseTasks, parseNotes } from '../ai/everywhere.js';
import { createGuideController } from './guide-overlay.js';
import {
  app, state, runtime, ui, esc, logo, SIDE, SIDE_OF, TAB_OF, AI_NOTE,
  aiAvailable, requireAi, current, docById, docTitle, shown, examLive,
  timeLeft, fmtTime, fmtDate, plural, today, isDark, backHead, noDoc,
  storageCardHTML, canDo, addCards, fmtAnswer, docsOnly, render, go,
  selectDoc, render as _renderUnused
} from './context.js';
import { ageModalHTML, reportSheetHTML, keyHelpHTML, updateDialogHTML, selExplainHTML, crisisHelplineHTML } from './modals.js';
import { viewHome, viewLibrary, viewHub } from './views/home.js';
import { viewStudy, viewSection } from './views/study.js';
import { viewNotes, scanTextModalHTML, scanCamModalHTML } from './views/notes.js';
import { viewTestSetup, viewExam, viewResult, viewExamLab, gridSheetHTML } from './views/test.js';
import { viewCards, viewErrors, viewPlanner, viewFocus, viewProgress, viewLiveMap, viewGaps, viewMission, focusLeft, rescheduleReminders } from './views/tools.js';
import { viewSmarty, viewChat, smartyAi, smartyConsent, smartyIndex } from './views/smarty.js';
import { viewCode } from './views/code.js';
import { viewMore, viewResults, viewSettings, viewAbout, viewPrivacy, viewTerms, viewBeta, viewDev, reportHTML } from './views/more.js';

void _renderUnused;

function getGuideRoot() {
  let el = document.getElementById('guide-root');
  if (!el) {
    el = document.createElement('div');
    el.id = 'guide-root';
    document.body.appendChild(el);
  }
  return el;
}

export function renderGuideLayer() {
  const g = ui.guide;
  if (!g) return;
  const host = getGuideRoot();
  const html = g.overlayHTML();
  if (host.dataset.lastHtml !== html) {
    host.dataset.lastHtml = html;
    host.innerHTML = html;
  }
}

export const guide = createGuideController({
  getRoot: () => app,
  getView: () => state.view,
  getAi: () => {
    try { return aiAvailable() ? requireAi('guide you on screen') : null; } catch { return null; }
  },
  onRender: () => renderGuideLayer()
});
ui.guide = guide;
ui.renderGuide = renderGuideLayer;

// Handle clicks inside #guide-root (lives outside #app so orb glides never clobber focused inputs/canvases).
getGuideRoot().addEventListener('click', e => {
  const actEl = e.target.closest('[data-guide-act]');
  if (actEl) {
    const a = actEl.dataset.guideAct;
    if (a === 'stop') guide.stop();
    else if (a === 'confirmHitl') guide.confirmHitl();
    else if (a === 'cancelHitl') { guide.state.pendingHitl = null; renderGuideLayer(); }
    return;
  }
  const modeEl = e.target.closest('[data-guide-mode]');
  if (modeEl) {
    const m = modeEl.dataset.guideMode;
    state.guideMode = m === 'auto' ? 'auto' : 'guide';
    guide.setMode(state.guideMode);
  }
});

export const timerBadge = () => examLive() ? `<span class="nav-badge" data-timer-badge>${fmtTime(timeLeft())}</span>` : '';

export function tabBtn(t) {
  const on = TAB_OF[state.view] === t.v;
  return `<button class="tab${on ? ' is-on' : ''}" data-view="${t.v}"${on ? ' aria-current="page"' : ''}>${icon(t.icon, 23, '', on ? 2.2 : 1.9)}<span>${t.label}</span>${t.v === 'test' ? timerBadge() : ''}</button>`;
}

export function mbarHTML() {
  return `<header class="mbar"><button class="icon-btn" data-action="drawerOpen" aria-label="Open menu" aria-controls="drawer" aria-expanded="${!!state.drawer}">${icon('menu', 22)}</button><button class="mbar-brand" data-view="home" aria-label="Prvlar home"><span class="wordmark">Prvlar</span></button><span class="mbar-sp"></span>${timerBadge()}</header>`;
}

export function focusPill() {
  const r = state.focusRun;
  if (r.phase === 'idle' || state.view === 'focus') return '';
  return `<button class="focus-pill ph-${r.phase}${r.running ? '' : ' is-paused'}" data-view="focus" aria-label="Open the focus timer">${icon(r.phase === 'focus' ? 'timer' : 'coffee', 17)}<span data-focus-badge>${fmtTime(focusLeft())}</span>${r.running ? '' : icon('pause', 14)}</button>`;
}

export function smFabHTML() {
  const hide = state.view === 'smarty' || (examLive() && state.view === 'test');
  const e = state.smEv;
  const orbState = guide.state.active ? guide.state.orbState : 'idle';
  const fab = (hide || e) ? '' : `<button class="sm-fab" data-action="smEvOpen" aria-label="Ask Smarty about this screen" aria-expanded="false">${smartyAvatarSVG({ state: orbState, size: 30 })}</button>`;
  if (!e || hide) return fab;
  const res = e.result;
  const gMode = state.guideMode === 'auto' ? 'auto' : 'guide';
  const guideBox = `<div class="sm-guide-launch">
<div class="sm-guide-launch-head"><b>${smartyAvatarSVG({ state: 'pointing', size: 20 })}Guide me on screen</b>
<div class="sm-guide-modes" role="group" aria-label="Guidance mode">
<button type="button" class="sm-guide-mode${gMode === 'guide' ? ' is-on' : ''}" data-guide-launch-mode="guide" aria-pressed="${gMode === 'guide'}">Guide Mode</button>
<button type="button" class="sm-guide-mode${gMode === 'auto' ? ' is-on' : ''}" data-guide-launch-mode="auto" aria-pressed="${gMode === 'auto'}">Auto-Navigate Mode</button>
</div></div>
<div class="sm-guide-launch-row"><input class="input" id="guide-goal" type="text" placeholder="e.g. Open Study Notes and scan a page" value="${esc(state.guideDraft || '')}" aria-label="Where should Smarty guide you?"><button type="button" class="btn primary sm" data-action="guideStart">Guide me</button></div>
</div>`;
  return `${fab}<div class="sheet-backdrop" data-action="smEvClose"></div><section class="sheet sm-ev" role="dialog" aria-modal="true" aria-labelledby="smev-h">
<div class="card-head"><h2 class="h2" id="smev-h">${smartyAvatarSVG({ state: e.busy ? 'thinking' : 'idle', size: 24 })}Smarty</h2><button class="icon-btn" data-action="smEvClose" aria-label="Close">${icon('x', 20)}</button></div>
<p class="fine">Looking at: <b>${esc(e.ctx.viewLabel)}</b>${e.ctx.title ? ' · ' + esc(e.ctx.title) : ''}</p>
<div class="sm-ev-acts">${SM_EV_ACTIONS.map(a => `<button class="chip chip-btn" data-smev="${a.id}"${e.busy ? ' disabled' : ''}>${icon(a.icon, 15)}${esc(a.label)}</button>`).join('')}</div>
<div class="composer"><textarea class="input" id="smevq" rows="2" placeholder="Ask about this screen…" aria-label="Ask Smarty about this screen">${esc(e.draft || '')}</textarea><button class="send" data-smev="ask" aria-label="Send"${e.busy ? ' disabled' : ''}>${e.busy ? '<span class="spin"></span>' : icon('send', 19)}</button></div>
${e.busy ? `<p class="fine" role="status"><span class="spin"></span> Smarty is working on “${esc(e.busyLabel || '')}”…</p>` : ''}
${res ? `<div class="sm-ev-res" role="status">${res.html}</div>${res.crisis ? '' : AI_NOTE}` : ''}
${guideBox}
${!aiAvailable() ? keyHelpHTML() : ''}</section>`;
}

export function readScreen() {
  const main = document.getElementById('main');
  const clone = main ? main.cloneNode(true) : null;
  clone?.querySelectorAll('input[type=password], .key-help, .toasts, script, style, svg').forEach(x => x.remove());
  const label = (GROUPS.flatMap(g => [[g.tab, g.label], ...(g.links || []).map(l => [l[0], l[2]])]).find(([v]) => v === state.view) || [state.view, state.view])[1];
  const doc = state.doc ? docById(state.doc) : null;
  return screenContext({ view: state.view, viewLabel: label, title: ['study', 'section', 'test', 'notes'].includes(state.view) && doc ? docTitle(doc) : (main?.querySelector('h1')?.textContent || ''), text: clone?.innerText || clone?.textContent || '' });
}

export async function smEvRun(id) {
  const e = state.smEv;
  if (!e || e.busy) return;
  const ask = id === 'ask' ? (document.getElementById('smevq')?.value || '').trim() : '';
  if (id === 'ask' && !ask) return;

  if (id === 'ask') {
    const pre = classifyIntent(ask, { docsOnly: docsOnly() });
    if (pre.route === ROUTES.HUMAN_SAFETY_BLOCK || pre.route === ROUTES.APP_SECURITY_BLOCK) {
      const blocked = pre.route === ROUTES.HUMAN_SAFETY_BLOCK
        ? (pre.crisis ? crisisHelplineReply() : safetyBlockReply())
        : securityBlockReply();
      e.draft = ask;
      e.busy = '';
      e.result = blocked.crisis
        ? { crisis: true, html: crisisHelplineHTML('') }
        : { html: `<p>${esc(blocked.text)}</p>` };
      render();
      return;
    }

    const reqAi = requireAi('use Smarty on this screen');
    if (!reqAi || !smartyConsent()) return;
    const ai = smartyAi();
    e.draft = ask;
    e.busy = id;
    e.busyLabel = 'your question';
    e.result = null;
    render();
    try {
      const userId = account()?.email || 'local-guest';
      const r = await routeSmartyRequest({
        query: ask,
        docs: state.docs,
        userId,
        ai,
        index: smartyIndex(),
        docsOnly: docsOnly(),
        extra: `CURRENT SCREEN: ${e.ctx.viewLabel}${e.ctx.title ? ' — ' + e.ctx.title : ''}\n${String(e.ctx.text || '').slice(0, 4000)}`
      });
      if (r.crisis) {
        e.result = { crisis: true, html: crisisHelplineHTML('') };
      } else if (r.blocked) {
        e.result = { html: `<p>${esc(r.text)}</p>` };
      } else {
        e.result = { html: fmtAnswer(String(r.text || ''), null) };
      }
    } finally {
      if (state.smEv === e) e.busy = '';
    }
    render();
    return;
  }

  const ai = requireAi('use Smarty on this screen');
  if (!ai || !smartyConsent()) return;
  e.draft = ask;
  e.busy = id;
  e.busyLabel = (SM_EV_ACTIONS.find(a => a.id === id) || { label: 'your question' }).label;
  e.result = null;
  render();
  try {
    const pr = actionPrompt(id, e.ctx, ask);
    const r = await smartyJson(ai, pr.user);
    if (id === 'cards') {
      const list = parseCards(r);
      if (!list.length) throw Error('Smarty could not find flashcard material on this screen.');
      const n = await addCards(list.map(c => newCard({ documentId: state.doc || null, front: c.front, back: c.back, source: e.ctx.viewLabel, origin: 'smarty' })));
      e.result = { html: `<p>${icon('checkCircle', 16)} Added ${plural(n, 'flashcard')}. They are due for review today.</p><button class="btn outline sm" data-view="cards">${icon('cards', 16)}Review now</button>` };
    } else if (id === 'notes' || id === 'test') {
      const n = parseNotes(r, e.ctx.title || 'Smarty notes');
      const title = (id === 'notes' ? 'Notes · ' : 'Test prep · ') + n.title;
      const d = await parseFile(new File([n.markdown], title.replace(/[\\/:*?"<>|]/g, '-').slice(0, 80) + '.md', { type: 'text/markdown' }));
      d.origin = 'smarty';
      await saveDocument(d);
      state.docs = await getDocuments();
      selectDoc(d.id);
      if (id === 'test') { state.smEv = null; go('test'); return; }
      e.result = { html: `<p>${icon('checkCircle', 16)} Saved notes as “${esc(docTitle(d))}”.</p><button class="btn outline sm" data-open="${esc(d.id)}">${icon('file', 16)}Open notes</button>` };
    } else if (id === 'plan') {
      const tasks = parseTasks(r, today(), planAddDay);
      if (!tasks.length) throw Error('Smarty could not make a plan from this screen.');
      for (const t of tasks) {
        const pl = { id: uuid(), kind: 'todo', title: t.title, date: t.date, time: '', documentId: null, done: false, created: Date.now(), origin: 'smarty' };
        await savePlan(pl);
        state.plans = [...state.plans, pl];
      }
      rescheduleReminders().catch(() => {});
      e.result = { html: `<p>${icon('checkCircle', 16)} Added ${plural(tasks.length, 'task')} to your planner.</p><ul class="fine">${tasks.map(t => `<li>${esc(fmtDate(dayStart(t.date)))}: ${esc(t.title)}</li>`).join('')}</ul><button class="btn outline sm" data-go="planner">${icon('calendar', 16)}Open planner</button>` };
    } else {
      e.result = { html: fmtAnswer(String(r?.text || r?.answer || ''), null) };
    }
  } finally {
    if (state.smEv === e) e.busy = '';
  }
  render();
}

export function sidebarHTML() {
  return `<nav class="sidebar" aria-label="Main">
<button class="brand" data-view="home" aria-label="Prvlar home">${logo()}<span class="wordmark">Prvlar</span></button>
<ul class="side-nav">${SIDE.filter(t => t.v !== 'dev' || canDo('dev')).map(t => { const on = SIDE_OF[state.view] === t.v; return `<li${t.head ? ' class="side-head"' : ''}><button class="side-link${on ? ' is-on' : ''}${t.head ? ' is-head' : ''}" data-view="${t.v}"${on ? ' aria-current="page"' : ''}>${icon(t.icon, 21)}<span>${t.label}</span>${t.v === 'test' ? timerBadge() : ''}</button></li>`; }).join('')}</ul>
${storageCardHTML()}
</nav>`;
}

export function topbarHTML() {
  return `<header class="topbar"><label class="search"><span class="sr-only">Search</span>${icon('search', 19)}<input type="search" id="gsearch" placeholder="Search documents, topics or notes…" value="${esc(state.search)}" autocomplete="off"></label>
<button class="icon-btn" data-action="toggleTheme" aria-label="${isDark() ? 'Use light theme' : 'Use dark theme'}" title="Theme">${icon(isDark() ? 'sun' : 'moon', 20)}</button></header>`;
}

export function toastsHTML() {
  if (!state.error && !state.notice) return '';
  return `<div class="toasts">${state.error ? `<div class="toast err" role="alert">${icon('alert', 20)}<p>${esc(state.error)}</p><button class="btn outline sm" data-action="reportFromToast">Report</button><button class="icon-btn sm" data-action="dismiss" aria-label="Dismiss">${icon('x', 18)}</button></div>` : ''}${state.notice ? `<div class="toast ok" role="status">${icon('checkCircle', 20)}<p>${esc(state.notice)}</p><button class="icon-btn sm" data-action="dismiss" aria-label="Dismiss">${icon('x', 18)}</button></div>` : ''}</div>`;
}

export function viewHTML() {
  const doc = current();
  switch (state.view) {
    case 'home': return viewHome();
    case 'library': return viewLibrary();
    case 'study': return doc ? viewStudy(doc) : noDoc('study');
    case 'section': return doc ? viewSection(doc) : noDoc('study');
    case 'test': return shown() ? viewResult(shown()) : !doc ? noDoc('test') : state.questions ? viewExam() : viewTestSetup(doc);
    case 'more': return viewMore();
    case 'results': return viewResults();
    case 'notes': return viewNotes();
    case 'chat': return doc ? viewChat(doc) : noDoc('chat');
    case 'settings': return viewSettings();
    case 'about': return viewAbout();
    case 'report': return reportHTML();
    case 'beta': return viewBeta();
    case 'smarty': return viewSmarty();
    case 'code': return viewCode();
    case 'dev': return viewDev();
    case 'practice': return viewHub('practice');
    case 'plan': return viewHub('plan');
    case 'licenses': return `${backHead('Open-source licences')}<div class="view narrow"><section class="card"><pre class="licenses">${esc(NOTICES)}</pre><p class="fine"><a href="./third-party-licenses.txt" target="_blank" rel="noopener">Full licence texts of every bundled package</a></p></section></div>`;
    case 'privacy': return viewPrivacy();
    case 'terms': return viewTerms();
    case 'examlab': return viewExamLab();
    case 'cards': return viewCards();
    case 'errors': return viewErrors();
    case 'planner': return viewPlanner();
    case 'focus': return viewFocus();
    case 'progress': return viewProgress();
    case 'livemap': return viewLiveMap();
    case 'gaps': return viewGaps();
    case 'mission': return viewMission();
    default: return viewHome();
  }
}

export function shellHTML() {
  const body = viewHTML();
  return `<div class="shell${state.dragging ? ' is-dragging' : ''}">
${sidebarHTML()}
<div class="stage">${topbarHTML()}${mbarHTML()}<main class="main v-${state.view}${examLive() && state.view === 'test' && !shown() ? ' is-exam' : ''}" id="main" tabindex="-1">${body}</main></div>
${state.drawer ? drawerHTML({ groups: GROUPS, convs: state.smConvs || [], current: state.view, account: account(), query: state.drawerQ || '', canDev: canDo('dev') }, { icon, esc }) : ''}
${smFabHTML()}${ageModalHTML()}${reportSheetHTML()}${focusPill()}${toastsHTML()}${selExplainHTML()}${scanTextModalHTML()}${scanCamModalHTML()}
${state.showGrid && state.questions ? gridSheetHTML() : ''}${state.update.dialog && state.update.release ? updateDialogHTML() : ''}
</div>`;
}

export function closeDrawer(rerender = true) {
  if (!state.drawer) return;
  state.drawer = false;
  state.drawerQ = '';
  if (rerender) {
    render();
    document.querySelector('.mbar [data-action=drawerOpen]')?.focus();
  }
}

export function setupDrawerAndSwipe() {
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && state.drawer) { e.preventDefault(); return closeDrawer(); }
    if (e.key === 'Escape' && state.ageAsk) { state.ageAsk = null; return render(); }
    if (e.key === 'Escape' && state.aiRep) { state.aiRep = null; return render(); }
    if (e.key === 'Escape' && state.smEv) { state.smEv = null; return render(); }
    if (e.key === 'Escape' && state.scanTextModal) { state.scanTextModal = null; return render(); }
    if (e.key === 'Escape' && state.scanCamModal) { ui.actions.scanCamClose?.(); return; }
    if (e.key === 'Tab' && state.drawer) {
      const f = [...document.querySelectorAll('.drawer button, .drawer input')].filter(x => !x.disabled);
      if (f.length) {
        const i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
      }
    }
  });
  let sx = -1, sy = 0;
  window.addEventListener('touchstart', e => { const t = e.touches[0]; sx = t && !state.drawer && innerWidth < 960 ? t.clientX : -1; sy = t?.clientY || 0; }, { passive: true });
  window.addEventListener('touchmove', e => { if (sx < 0) return; const t = e.touches[0]; if (edgeSwipe({ startX: sx, startY: sy, x: t.clientX, y: t.clientY })) { sx = -1; ui.actions.drawerOpen(); } }, { passive: true });
  window.addEventListener('touchend', () => { sx = -1; }, { passive: true });
  let dx = -1;
  window.addEventListener('touchstart', e => { dx = state.drawer && e.target.closest?.('.drawer') ? e.touches[0].clientX : -1; }, { passive: true });
  window.addEventListener('touchmove', e => { if (dx >= 0 && dx - e.touches[0].clientX > 70) { dx = -1; closeDrawer(); } }, { passive: true });
}

// Keep runtime reference accessible if drawer search updates dynamically.
export function updateDrawerInPlace() {
  const old = document.querySelector('.drawer');
  if (!old) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = drawerHTML({ groups: GROUPS, convs: state.smConvs || [], current: state.view, account: account(), query: state.drawerQ, canDev: canDo('dev') }, { icon, esc });
  old.replaceWith(tmp.querySelector('.drawer'));
  runtime.drawerJustOpened = false;
}

ui.shellHTML = shellHTML;
ui.viewHTML = viewHTML;
ui.closeDrawer = closeDrawer;
