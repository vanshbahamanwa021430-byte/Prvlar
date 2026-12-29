import { GROUPS } from '../../core/nav.js';
import { outline } from '../../study/documents.js';
import { heroArt } from '../../core/brand.js';
import { icon } from '../../core/icons.js';
import { pctOf, dayStart, daysUntil, streaks } from '../../study/progress.js';
import { weakTopics as tutorWeak, emptyProfile } from '../../ai/tutor.js';
import { PHASES } from './tools.js';
import {
  state, esc, ACCEPT, userName, userStream, ownerBadge, brandHead,
  fileGlyph, typeOf, importBtn, fileTiles, current, docTitle, docAttempts,
  studyable, studied, pct, plural, unitOf, noteKey, aiAvailable, aiName,
  dueCount, openErrors, progressStats, activeDays, today, minutesOn,
  recommendations, canDo, masteryBar, STK
} from '../context.js';
import { sortPlans, recAction } from './tools.js';

const QUOTES = [
  ['The roots of education are bitter, but the fruit is sweet.', 'Aristotle'],
  ['An investment in knowledge pays the best interest.', 'Benjamin Franklin'],
  ['Live as if you were to die tomorrow. Learn as if you were to live forever.', 'Mahatma Gandhi']
];

export const vtExtras = () => {
  const q = QUOTES[new Date().getDate() % QUOTES.length];
  const ex = state.plans.filter(p => p.kind === 'exam' && p.date && daysUntil(p.date) >= 0).sort((a, b) => a.date - b.date)[0];
  const dt = ex ? new Date(dayStart(ex.date)) : null;
  const tile = `<button class="cl-cal" data-view="planner"><span class="cl-cal-m">${dt ? dt.toLocaleString('en', { month: 'short' }).toUpperCase() + ' ' + dt.getDate() : 'PLANNER'}</span><b>${ex ? daysUntil(ex.date) : '+'}</b><span class="cl-cal-d">${ex ? 'days to go' : 'add exam'}</span>${ex ? `<span class="cl-cal-t">${esc(ex.title)}</span>` : ''}<span class="cl-postmark">KNOWLEDGE ✦ ATLAS</span></button>`;
  return `<div class="vt-only cl-row"><figure class="cl-quote">${STK.tape}<blockquote>“${esc(q[0])}”</blockquote><figcaption>— ${esc(q[1])}</figcaption>${STK.heart}</figure>${tile}</div><div class="vt-only cl-stickers" aria-hidden="true">${STK.star}${STK.stamp}<span class="cl-label-stk">study hard,<br>dream big</span>${STK.seal}${STK.star}</div>`;
};

export const omExtras = () => {
  const q = QUOTES[new Date().getDate() % QUOTES.length];
  const ex = state.plans.filter(p => p.kind === 'exam' && p.date && daysUntil(p.date) >= 0).sort((a, b) => a.date - b.date)[0];
  const tile = ex ? (() => { const dt = new Date(dayStart(ex.date)); return `<button class="om-cal" data-view="planner"><span class="om-cal-m">${dt.toLocaleString('en', { month: 'short' }).toUpperCase()}</span><b>${dt.getDate()}</b><span class="om-cal-d">${daysUntil(ex.date)} days</span><span class="om-cal-t">${esc(ex.title)}</span></button>`; })() : `<button class="om-cal" data-view="planner"><span class="om-cal-m">PLAN</span><b>+</b><span class="om-cal-d">Add exam</span></button>`;
  return `<div class="om-only om-row"><figure class="om-quote"><span class="om-orn">◆</span><blockquote>“${esc(q[0])}”</blockquote><figcaption>— ${esc(q[1])}</figcaption></figure>${tile}</div><div class="om-only om-div"><i></i><span>◆</span><i></i></div>`;
};

export function themeHero(doc, done, total) {
  return `<section class="th-only th-hero"><div class="th-hero-art" aria-hidden="true"></div><div class="th-hero-body"><span class="th-hero-eyebrow">${icon('sparkles', 15)}Tonight's study quest</span><h2>${esc(docTitle(doc))}</h2><p>${done} of ${total} sections explored · keep the streak glowing</p><div class="th-hero-actions"><button class="th-pill light" data-open="${esc(doc.id)}">${icon('map', 17)}Open map</button><button class="th-pill ghost" data-view="cards" aria-label="Review cards">${icon('cards', 18)}</button></div></div></section>`;
}

export function todayCard() {
  const s = streaks(activeDays(), today()), m = minutesOn(today()), due = dueCount(), rec = recommendations()[0];
  const exam = state.plans.filter(p => p.kind === 'exam' && daysUntil(p.date) >= 0).sort(sortPlans)[0];
  return `<section class="card today-card"><div class="today-grid">
<button class="today-item" data-view="progress"><span class="streak${s.today ? ' is-lit' : ''}">${icon('flame', 22)}</span><b>${s.current}</b><span>Day streak</span></button>
<button class="today-item" data-view="focus"><span class="feature-icon f-violet">${icon('timer', 20)}</span><b>${m}/${state.goals.dailyMinutes}</b><span>Minutes today</span></button>
<button class="today-item" data-view="cards"><span class="feature-icon f-amber">${icon('cards', 20)}</span><b>${due}</b><span>Cards due</span></button>
<button class="today-item" data-view="planner"><span class="feature-icon f-green">${icon('calendar', 20)}</span><b>${exam ? (daysUntil(exam.date) === 0 ? 'Today' : daysUntil(exam.date) + 'd') : '–'}</b><span>${exam ? esc(exam.title.slice(0, 22)) : 'No exam'}</span></button></div>
${rec ? `<button class="rec slim" ${recAction(rec)}>${icon('bulb', 18)}<span class="lr-text"><b>Next: ${esc(rec.title)}</b></span>${icon('chevR', 18)}</button>` : ''}</section>`;
}

export function weakCard() {
  const w = tutorWeak(state.learner || emptyProfile(), 3);
  if (!w.length) return '';
  return `<section class="card weak-card"><div class="card-head"><h2 class="h2">${icon('target', 18)} Weak topics</h2><button class="link-btn" data-go="smarty:profile">See all</button></div><ul class="sm-topics">${w.map(masteryBar).join('')}</ul><button class="btn outline sm" data-go="smarty:practice">${icon('sparkles', 16)}Practise these</button></section>`;
}

export function viewHome() {
  const hero = (compact) => `<section class="hero${compact ? ' is-compact' : ''}">${compact ? '' : `<div class="hero-art-wrap">${heroArt()}</div>`}
<h1 class="hero-title">${compact ? 'Add another document' : '<span>Turn any document</span> <span>into a study map</span>'}</h1>
${compact ? '' : '<p class="hero-sub">Import your notes, textbooks or research papers and get a structured map, simple explanations and tests.</p>'}
${importBtn('btn btn-hero', 'Import a document')}${fileTiles()}</section>`;
  if (!state.docs.length) {
    const h = new Date().getHours(), hi = h < 5 ? 'Studying late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
    return `${brandHead()}<div class="view narrow"><header class="greet is-empty"><h1>${hi}${userName() ? ', ' + esc(userName()) : ''}</h1>${ownerBadge()}</header>${hero(false)}${userStream() === 'cs' ? `<section class="quick3" aria-label="Quick actions"><button class="quick" data-view="code">${icon('code', 22)}<span>Smarty Code</span></button><button class="quick" data-view="smarty">${icon('brain', 22)}<span>Ask Smarty</span></button></section>` : ''}</div>`;
  }
  const doc = current() || state.docs[0];
  const total = studyable(doc).length, done = studied(doc), atts = state.attempts;
  const avg = atts.length ? Math.round(atts.reduce((s, a) => s + pctOf(a), 0) / atts.length) : null;
  const studiedAll = state.docs.reduce((s, d) => s + studied(d), 0);
  const hour = new Date().getHours(), hello = hour < 5 ? 'Studying late' : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const quick = `<section class="quick3" aria-label="Quick actions">${userStream() === 'cs' ? `<button class="quick" data-view="code">${icon('code', 22)}<span>Smarty Code</span></button>` : ''}<button class="quick" data-view="smarty">${icon('brain', 22)}<span>Ask Smarty</span></button><button class="quick" data-view="test">${icon('test', 22)}<span>Start practice</span></button><label class="quick file-btn">${icon('plus', 22)}<span>Add document</span><input type="file" data-import multiple accept="${ACCEPT}" aria-label="Add document"></label></section>`;
  return `${brandHead()}<div class="view home-dash">
<header class="greet"><h1>${hello}${userName() ? ', ' + esc(userName()) : ''}</h1>${ownerBadge()}<p>Here’s your study day.</p></header>
${omExtras()}${vtExtras()}${themeHero(doc, done, total)}
${quick}
<section class="card continue">
  <div class="continue-top"><span class="ftile-icon big">${fileGlyph(typeOf(doc.name))}</span><div class="continue-text"><span class="eyebrow-free">Continue where you left off</span><h2>${esc(docTitle(doc))}</h2><div class="progress-row"><span class="meter"><span style="width:${pct(done, total)}%"></span></span><span>${done} of ${total} studied</span></div></div></div>
  <div class="continue-actions"><button class="btn primary" data-open="${esc(doc.id)}">${icon('map', 19)}Open study map</button></div>
</section>
${todayCard()}
${weakCard()}
${avg != null ? `<p class="fine center">${plural(atts.length, 'test')} taken · average ${avg}% · ${plural(studiedAll, 'section')} studied</p>` : ''}
</div>`;
}

export function docCard(d) {
  const atts = docAttempts(d.id), best = atts.length ? Math.max(...atts.map(pctOf)) : null;
  const total = studyable(d).length, done = studied(d);
  return `<li class="doc-card${d.id === state.doc ? ' is-current' : ''}">
<button class="doc-main" data-open="${esc(d.id)}" aria-label="Open ${esc(docTitle(d))}">
<span class="ftile-icon">${fileGlyph(typeOf(d.name))}</span>
<span class="doc-text"><span class="doc-name">${esc(docTitle(d))}</span><span class="doc-file">${esc(d.name)}</span>
<span class="chips"><span class="chip">${plural(d.sections.length, unitOf(d))}</span>${total ? `<span class="chip">${done} of ${total} studied</span>` : ''}${best !== null ? `<span class="chip good">Best ${best}%</span>` : ''}</span>
${total ? `<span class="meter"><span style="width:${pct(done, total)}%"></span></span>` : ''}</span></button>
<button class="icon-btn" data-del="${esc(d.id)}" aria-label="Delete ${esc(docTitle(d))}" title="Delete">${icon('trash', 19)}</button></li>`;
}

export function searchResults(q) {
  const term = q.trim().toLowerCase();
  const hit = s => String(s || '').toLowerCase().includes(term);
  const snippet = t => { const s = String(t || ''), i = s.toLowerCase().indexOf(term); if (i < 0) return esc(s.slice(0, 110)); const a = Math.max(0, i - 40); return (a ? '…' : '') + esc(s.slice(a, i)) + '<mark>' + esc(s.slice(i, i + term.length)) + '</mark>' + esc(s.slice(i + term.length, i + term.length + 70)) + '…'; };
  const docs = state.docs.filter(d => hit(docTitle(d)) || hit(d.name));
  const secs = [], notes = [];
  for (const d of state.docs) {
    for (const n of outline(d)) {
      if (n.id === 'root') continue;
      if (hit(n.title) || hit(n.text)) secs.push({ d, n });
      const note = state.notes[noteKey(n.id, d.id)];
      if (note && hit(note)) notes.push({ d, n, note });
    }
    const rootNote = state.notes[noteKey('root', d.id)];
    if (rootNote && hit(rootNote)) notes.push({ d, n: { id: 'root', title: 'Notes about the whole document' }, note: rootNote });
  }
  const row = (d, n, text, tab) => `<li><button class="result-row" data-docnode="${esc(d.id)}:${esc(n.id)}"${tab ? ` data-tab="${tab}"` : ''}><span class="result-title">${esc(n.title)}</span><span class="result-sub">${esc(docTitle(d))}</span><span class="result-snip">${text}</span></button></li>`;
  if (!docs.length && !secs.length && !notes.length) return `<div class="empty card">${icon('search', 30)}<h2>Nothing found</h2><p>No document, section or note contains “${esc(q.trim())}”.</p></div>`;
  return `${docs.length ? `<h2 class="section-h">Documents</h2><ul class="doc-list">${docs.map(docCard).join('')}</ul>` : ''}
${secs.length ? `<h2 class="section-h">Sections <span class="count">${secs.length}</span></h2><ul class="results-list">${secs.slice(0, 25).map(({ d, n }) => row(d, n, snippet(hit(n.text) ? n.text : n.title))).join('')}</ul>` : ''}
${notes.length ? `<h2 class="section-h">Notes <span class="count">${notes.length}</span></h2><ul class="results-list">${notes.slice(0, 25).map(({ d, n, note }) => row(d, n, snippet(note), 'notes')).join('')}</ul>` : ''}`;
}

export const hubSub = v => ({
  errors: `${plural(openErrors().length, 'question')} to retry`,
  results: `${plural(state.attempts.length, 'test')} so far`,
  cards: `${plural(dueCount(), 'card')} to review`,
  focus: state.focusRun.phase !== 'idle' ? `${PHASES[state.focusRun.phase]} · ${state.focusRun.running ? 'running' : 'paused'}` : null,
  progress: `Level ${progressStats().lvl.level} · ${plural(progressStats().current, 'day')} streak`,
  settings: aiAvailable() ? `AI: ${aiName()}` : 'Set up the AI helper'
})[v];
export const navAttr = v => v.includes(':') ? `data-go="${esc(v)}"` : `data-view="${esc(v)}"`;
export const hubList = links => `<ul class="list card hub-list">${links.filter(([v]) => (v !== 'dev' || canDo('dev')) && (v !== 'beta' || canDo('beta'))).map(([v, ic, label, sub]) => `<li><button class="list-row" ${navAttr(v)}><span class="feature-icon f-blue">${icon(ic, 21)}</span><span class="lr-text"><b>${esc(label)}</b><span>${esc(hubSub(v) || sub)}</span></span>${icon('chevR', 20)}</button></li>`).join('')}</ul>`;

export function viewLibrary() {
  const searching = state.search.trim().length >= 2;
  return `${brandHead()}<div class="view">
<header class="page-head"><div><h1 class="title">Study</h1><p class="muted">${plural(state.docs.length, 'document')} on this device</p></div>${importBtn('btn primary', 'Import')}</header>
<nav class="study-links" aria-label="Study tools">${GROUPS[1].links.filter(([v]) => v !== 'library').map(([v, ic, label]) => `<button class="study-link" ${navAttr(v)}>${icon(ic, 20)}<span>${esc(label)}</span>${v === 'cards' && dueCount() ? `<b class="nav-badge">${dueCount()}</b>` : ''}</button>`).join('')}</nav>
<label class="search search-inline"><span class="sr-only">Search</span>${icon('search', 19)}<input type="search" id="lsearch" placeholder="Search documents, topics or notes…" value="${esc(state.search)}" autocomplete="off"></label>
${searching ? searchResults(state.search) : state.docs.length ? `<ul class="doc-list">${state.docs.map(docCard).join('')}</ul><p class="drop-hint">${icon('upload', 18)}You can also drop PDF, Word, PowerPoint, text or Markdown files anywhere on this window.</p>`
    : `<div class="empty card">${icon('library', 34)}<h2>Your library is empty</h2><p>Import a PDF, Word, PowerPoint, text or Markdown file.</p>${fileTiles()}</div>`}
</div>`;
}

export function viewHub(tab) {
  const g = GROUPS.find(x => x.tab === tab);
  const primary = tab === 'practice' ? `<button class="btn primary big block" data-view="test">${icon('test', 19)}Start a practice test</button>` : tab === 'plan' ? `<button class="btn primary big block" data-view="planner">${icon('plus', 19)}Add an exam or to-do</button>` : '';
  const weak = tab === 'practice' ? weakCard() : tab === 'plan' ? todayCard() : '';
  return `${brandHead()}<div class="view narrow hub"><h1 class="title page-title">${esc(g.label)}</h1>${primary}${weak}${hubList(g.links)}</div>`;
}
