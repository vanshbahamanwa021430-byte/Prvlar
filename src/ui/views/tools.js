import { outline } from '../../study/documents.js';
import { answerText } from '../../exams/examprofile.js';
import { saveCards, saveSession, savePlan, getDays, bumpDay, setSetting } from '../../core/storage.js';
import { review, preview, whenLabel, isNew, dueQueue, deckStats } from '../../study/srs.js';
import { pctOf, dayStart, addDays, lastDays, BADGES, earnedBadges, errorEntries, daysUntil, nextPhase } from '../../study/progress.js';
import { scheduleReminders, scheduleFocusEnd, cancelFocusEnd, notifyNow } from '../../study/notify.js';
import { SOUNDS, soundSupported, playAmbient, stopAmbient, chime } from '../../study/sound.js';
import { music, CURATED, spotifyUri, musicTimer } from '../../study/music.js';
import { speechSupported } from '../../study/speech.js';
import { conceptNodes, graphEdges, conceptResults } from '../../study/livemap.js';
import { conceptMastery, recommendNext, missionControl } from '../../study/mastery.js';
import { findGaps, gapSentence } from '../../study/gaps.js';
import { validateGraph } from '../../study/graphcheck.js';
import { adjustPlan, planProgress } from '../../study/countdown.js';
import { weeklyReport, nextWeeklyAt } from '../../study/weekly.js';
import { isNative, uuid } from '../../core/platform.js';
import { icon } from '../../core/icons.js';
import {
  state, esc, backHead, seg, docById, curDoc, docTitle, titleOf, docOptions,
  noDocs, fmtTime, fmtDate, fmtMin, plural, pct, today, minutesOn, dayRow,
  dueCount, openErrors, weakAll, recommendations, progressStats, nodeForSource,
  aiAvailable, aiName, writeJSON, render, go, fail
} from '../context.js';
import { figureHTML } from './test.js';

export const sortPlans = (a, b) => (a.date || '9999').localeCompare(b.date || '9999') || (a.time || '').localeCompare(b.time || '');
export const countdownText = d => d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : d > 1 ? `${d} days` : `${-d} day${d === -1 ? '' : 's'} ago`;
export const atTime = (date, time) => { const [h, m] = String(time || '09:00').split(':').map(Number); const t = new Date(dayStart(date)); t.setHours(h || 0, m || 0, 0, 0); return t.getTime(); };

/* ---------- flashcards ---------- */
export function startReview(documentId = null, nodeId = null) {
  let queue = dueQueue(state.cards, { documentId, limit: 100, newLimit: state.goals.dailyCards || 20 });
  if (nodeId) queue = state.cards.filter(c => c.documentId === documentId && c.nodeId === nodeId);
  if (!queue.length) { state.notice = 'Nothing to review right now. New cards and due cards appear here.'; return go(state.view, { keep: true, push: false }); }
  state.fc = { queue: queue.map(c => c.id), i: 0, flipped: false, done: 0, right: 0, docId: documentId };
  go('cards', { keep: true });
}

export async function gradeCard(q) {
  const fc = state.fc; if (!fc) return;
  const card = state.cards.find(c => c.id === fc.queue[fc.i]); if (!card) return;
  const next = review(card, q);
  state.cards = state.cards.map(c => c.id === card.id ? next : c);
  await saveCards([next]);
  bumpDay(today(), { reviews: 1, correct: q >= 3 ? 1 : 0 }).then(async () => { state.days = await getDays(); }).catch(() => {});
  fc.done++; if (q >= 3) fc.right++;
  if (q < 3) fc.queue.push(card.id);
  fc.i++; fc.flipped = false;
  render();
}

const cardText = t => esc(t).replace(/\n/g, '<br>');

export function deckCards(d) {
  if (!d.cards.length) return '<p class="muted">No cards in this deck yet.</p>';
  const now = Date.now();
  return `<ul class="card-rows">${d.cards.sort((a, b) => a.due - b.due).map(c => `<li><div class="cr-text"><span>${esc(c.front.split('\n')[0].slice(0, 140))}</span><span class="fine">${isNew(c) ? 'New' : c.due <= now ? 'Due now' : 'Due in ' + whenLabel(c.due - now)}${c.origin === 'mistake' ? ' · from a mistake' : c.origin === 'ai' ? ' · made by Smarty' : ''}</span></div><button class="icon-btn sm" data-delcard="${esc(c.id)}" aria-label="Delete card" title="Delete card">${icon('trash', 17)}</button></li>`).join('')}</ul>`;
}

export function sectionCards(doc, node) {
  const mine = state.cards.filter(c => c.documentId === doc.id && c.nodeId === node.id);
  return `<section class="card"><div class="ask-head"><span class="ask-icon amber">${icon('cards', 20)}</span><h2>Flashcards for this section</h2></div>
${node.text ? (!aiAvailable() ? `<p class="muted">Set up an AI service to write cards for you, or add your own below.</p>` : `<button class="btn primary" data-action="fcAI"${state.busy ? ' disabled' : ''}>${state.busy === 'cards' ? '<span class="spin"></span>Smarty is making cards…' : icon('sparkles', 18) + 'Make flashcards with AI'}</button><p class="fine">Uses ${esc(aiName())}. Only this section’s text is sent, after you confirm.</p>`) : ''}
${mine.length ? `<div class="row"><button class="btn outline" data-review-node="${esc(node.id)}">${icon('cards', 18)}Study these ${mine.length}</button></div>${deckCards({ cards: mine })}` : '<p class="muted">No cards for this section yet.</p>'}
<h3 class="h3">Add your own</h3>
<label class="field"><span>Front</span><textarea class="input" id="fc-front" rows="2" placeholder="Question"></textarea></label>
<label class="field"><span>Back</span><textarea class="input" id="fc-back" rows="3" placeholder="Answer"></textarea></label>
<button class="btn outline" data-action="fcAddHere">${icon('plus', 18)}Add card</button></section>`;
}

export function viewCards() {
  const fc = state.fc;
  if (fc) {
    if (fc.i >= fc.queue.length) {
      return `${backHead('Flashcards')}<div class="view narrow"><section class="card empty">${icon('checkCircle', 34)}<h2>Session complete</h2><p>You reviewed ${plural(fc.done, 'card')}, ${pct(fc.right, fc.done)}% remembered. Cards come back when they are due.</p>
<div class="row center-row"><button class="btn primary" data-action="fcEnd">${icon('cards', 18)}Back to decks</button>${dueCount(fc.docId) ? `<button class="btn outline" data-review="${esc(fc.docId || '')}">Keep going (${dueCount(fc.docId)})</button>` : ''}</div></section></div>`;
    }
    const card = state.cards.find(c => c.id === fc.queue[fc.i]);
    if (!card) { fc.i++; return viewCards(); }
    const p = preview(card);
    return `${backHead('Flashcards', `<button class="icon-btn" data-action="fcEnd" aria-label="End session" title="End session">${icon('x', 20)}</button>`, true)}<div class="view narrow fc-view"><div class="th-only th-fc-art" aria-hidden="true"></div>
<div class="fc-top"><span class="chip">${esc(titleOf(card.documentId))}</span><span class="fine">${fc.i + 1} of ${fc.queue.length}</span></div>
<div class="qbar" aria-hidden="true"><span style="width:${pct(fc.i, fc.queue.length)}%"></span></div>
<button class="fc-card${fc.flipped ? ' is-flipped' : ''}" data-action="fcFlip" aria-label="${fc.flipped ? 'Answer shown' : 'Show the answer'}">
<span class="fc-face"><span class="fc-label">${card.origin === 'mistake' ? 'From a test mistake' : isNew(card) ? 'New card' : 'Question'}</span><span class="fc-text">${cardText(card.front)}</span></span>
${fc.flipped ? `<span class="fc-face fc-back"><span class="fc-label">Answer</span><span class="fc-text">${cardText(card.back)}</span>${card.source ? `<span class="fine">${icon('file', 14)} ${esc(card.source)}</span>` : ''}</span>` : `<span class="fc-hint">${icon('eye', 18)}Tap to show the answer</span>`}
</button>
${fc.flipped ? `<div class="fc-grades">${p.map(g => `<button class="fc-grade g-${g.key}" data-grade="${g.q}"><b>${g.label}</b><span>${g.label2}</span></button>`).join('')}</div><p class="fine center">How well did you remember it? Harder cards come back sooner.</p>`
      : `<button class="btn primary big block" data-action="fcFlip">${icon('eye', 19)}Show answer</button>`}
${speechSupported() ? `<button class="link-btn center-btn" data-speak-card="${fc.flipped ? 'back' : 'front'}">${icon('volume', 16)}Read aloud</button>` : ''}
</div>`;
  }
  const decks = [...new Set([...state.docs.map(d => d.id), ...state.cards.map(c => c.documentId || '')])].map(id => ({ id, cards: state.cards.filter(c => (c.documentId || '') === (id || '')) })).filter(d => d.id || d.cards.length);
  const all = deckStats(state.cards), due = dueCount();
  return `${backHead('Flashcards')}<div class="view narrow">
<section class="stats3"><div class="stat${due ? ' good' : ''}"><b>${due}</b><span>To review now</span></div><div class="stat"><b>${all.fresh}</b><span>New</span></div><div class="stat"><b>${all.total}</b><span>${all.total === 1 ? 'Card' : 'Cards'}</span></div></section>
<button class="btn primary big block" data-review=""${due ? '' : ' disabled'}>${icon('cards', 20)}${due ? `Study ${plural(due, 'card')}` : 'No cards due'}</button>
<p class="fine center">Spaced repetition: cards you find hard come back sooner, easy ones later. Open a section’s <b>Cards</b> tab to make cards with AI.</p>
<h2 class="section-h">Decks</h2>
${decks.length ? `<ul class="deck-list">${decks.map(d => {
    const s = deckStats(d.cards), n = dueCount(d.id || null), open = state.cardsOpen === (d.id || '-');
    return `<li class="card deck"><div class="deck-head"><span class="feature-icon f-amber">${icon('cards', 20)}</span><div class="deck-text"><b>${esc(titleOf(d.id))}</b><span class="fine">${plural(s.total, 'card')} · ${s.fresh} new · ${s.mature} learned${s.lapses ? ` · ${plural(s.lapses, 'lapse')}` : ''}</span></div>
<button class="btn ${n ? 'primary' : 'outline'} sm" data-review="${esc(d.id || '')}"${n ? '' : ' disabled'}>${n ? `Study ${n}` : 'Done'}</button></div>
<button class="link-btn" data-deck="${esc(d.id || '-')}">${open ? 'Hide cards' : `Show cards${s.total ? '' : ' and add one'}`}</button>${open ? deckCards(d) : ''}</li>`;
  }).join('')}</ul>`
    : `<div class="empty card">${icon('cards', 34)}<h2>No flashcards yet</h2><p>Import a document, then make cards from any section, or add your own below. Questions you get wrong in tests become cards automatically.</p></div>`}
<section class="card"><h2 class="h2">${icon('plus', 20)}Add a card</h2>
<label class="field"><span>Deck</span><select class="input select" id="fc-doc">${docOptions(state.cardsOpen && state.cardsOpen !== '-' ? state.cardsOpen : state.doc || '', 'No document')}</select></label>
<label class="field"><span>Front (question)</span><textarea class="input" id="fc-front" rows="2" placeholder="What is…?"></textarea></label>
<label class="field"><span>Back (answer)</span><textarea class="input" id="fc-back" rows="3" placeholder="The answer"></textarea></label>
<button class="btn primary" data-action="fcAdd">${icon('plus', 18)}Add card</button></section></div>`;
}

/* ---------- error log ---------- */
export const saveErrLog = () => setSetting('errorlog', state.errLog).catch(() => {});

export async function retryResult(key, right) {
  const log = state.errLog[key] || (state.errLog[key] = { tries: 0 });
  log.tries = (log.tries || 0) + 1; log.last = Date.now();
  if (right && !log.fixed) { log.fixed = true; bumpDay(today(), { fixed: 1 }).then(async () => { state.days = await getDays(); }).catch(() => {}); }
  await saveErrLog();
}

function errorRow(e) {
  const q = e.question, log = state.errLog[e.key] || {}, open = state.retry?.key === e.key, r = state.retry;
  const yours = answerText(q, e.answer);
  let body = '';
  if (open) {
    if (q.type === 'mcq') {
      body = `<div class="options">${q.options.map((o, j) => { const picked = r.choice === j, show = r.choice !== undefined; const cls = show ? (j === q.correct ? ' is-right' : picked ? ' is-wrong' : '') : ''; return `<button class="option${cls}" data-retry-pick="${j}"${show ? ' disabled' : ''}><span class="opt-letter">${'ABCD'[j]}</span><span class="opt-text">${esc(o)}</span></button>`; }).join('')}</div>
${r.choice !== undefined ? `<div class="status ${r.choice === q.correct ? 'ok' : 'warn'}">${icon(r.choice === q.correct ? 'checkCircle' : 'alert', 20)}<p>${r.choice === q.correct ? 'Correct! Marked as fixed.' : `Not quite. The answer is ${'ABCD'[q.correct]}.`} ${esc(q.solution)}</p></div>` : ''}`;
    } else {
      body = `<textarea class="input" rows="4" id="retry-text" placeholder="Write your answer again…">${esc(r.text || '')}</textarea>
${r.shown ? `<div class="solution"><p class="smarty-tag">${icon('smarty', 15)} <b>Smarty explains</b></p><p>${esc(q.solution)}</p>${q.rubric ? `<p><b>Marking points:</b> ${esc(q.rubric)}</p>` : ''}</div><div class="row"><button class="btn primary sm" data-retry-self="1">${icon('check', 17)}I got it right</button><button class="btn outline sm" data-retry-self="0">Not yet</button></div>` : `<button class="btn primary sm" data-action="retryShow">Check against the model answer</button>`}`;
    }
  }
  const doc = docById(e.documentId), node = nodeForSource(doc, q.source);
  return `<li class="card err${log.fixed ? ' is-fixed' : ''}"><div class="err-head"><span class="chip${log.fixed ? ' good' : ' warn'}">${log.fixed ? 'Fixed' : q.type === 'mcq' ? 'Multiple choice' : 'Written'}</span><span class="fine">${esc(doc ? docTitle(doc) : e.documentName || 'Deleted document')} · ${esc(fmtDate(e.at))}${log.tries ? ` · ${plural(log.tries, 'retry')}`.replace('retrys', 'retries') : ''}</span></div>
<h3 class="err-q">${esc(q.prompt)}</h3>${figureHTML(q)}
${open ? body : `<p class="fine">Your answer: ${esc(yours.slice(0, 200))}</p>`}
<div class="row">${open ? `<button class="btn outline sm" data-action="retryClose">Close</button>` : `<button class="btn primary sm" data-retry="${esc(e.key)}">${icon('restore', 17)}Retry</button>`}
${state.cards.some(c => c.id === `err:${e.key}`) ? '' : `<button class="btn outline sm" data-errcard="${esc(e.key)}">${icon('cards', 17)}Make a card</button>`}
${node ? `<button class="btn outline sm" data-docnode="${esc(doc.id)}:${esc(node.id)}">${icon('read', 17)}Open section</button>` : ''}</div></li>`;
}

export function viewErrors() {
  const all = errorEntries(state.attempts), f = state.errFilter;
  const list = all.filter(e => f === 'all' || e.key === state.retry?.key ? true : f === 'fixed' ? state.errLog[e.key]?.fixed : !state.errLog[e.key]?.fixed);
  return `${backHead('Mistakes')}<div class="view narrow"><p class="muted page-sub">Every question you got wrong in a test. Retry them until you get them right.</p>
${seg('errf', f, [['open', `To retry (${all.filter(e => !state.errLog[e.key]?.fixed).length})`], ['fixed', `Fixed (${all.filter(e => state.errLog[e.key]?.fixed).length})`], ['all', 'All']])}
${list.length ? `<ol class="err-list">${list.slice(0, 80).map(errorRow).join('')}</ol>` : `<div class="empty card">${icon('checkCircle', 34)}<h2>${all.length ? 'Nothing here' : 'No mistakes yet'}</h2><p>${all.length ? 'Try the other tab.' : 'After a test, questions you got wrong appear here to retry.'}</p></div>`}</div>`;
}

/* ---------- planner & reminders ---------- */
export async function rescheduleReminders() {
  const r = state.remind, list = [];
  for (const p of state.plans) {
    if (p.kind === 'exam' && r.exams && p.date) {
      for (const [days, label] of [[7, 'in a week'], [1, 'tomorrow']]) list.push({ id: `${p.id}:${days}`, title: `Exam ${label}: ${p.title}`, body: p.documentId ? `Revise ${titleOf(p.documentId)} in Prvlar.` : 'Open Prvlar to revise.', at: atTime(addDays(p.date, -days), '09:00') });
      list.push({ id: `${p.id}:0`, title: `Exam today: ${p.title}`, body: 'Good luck! A quick flashcard review can help.', at: atTime(p.date, '07:30') });
    }
    if (p.kind === 'todo' && r.todos && p.date && !p.done) list.push({ id: `${p.id}:due`, title: `Due ${p.time ? 'now' : 'today'}: ${p.title}`, body: 'From your Prvlar planner.', at: atTime(p.date, p.time || '09:00') });
  }
  const [h, m] = String(r.time || '19:00').split(':').map(Number);
  const daily = r.daily ? { hour: h || 19, minute: m || 0, title: 'Time to study', body: `Keep your streak going: your goal is ${fmtMin(state.goals.dailyMinutes)} today.` } : null;
  if (r.weekly) { const w = thisWeek(); list.push({ id: 'weekly-report', title: 'Your week in Prvlar', body: `${fmtMin(w.minutes)} studied, ${w.reviews} cards reviewed, ${w.tests} tests taken.`, at: nextWeeklyAt(Date.now()) }); }
  return scheduleReminders(list, daily);
}

function examRow(e, t) {
  const d = daysUntil(e.date, t), cls = d < 0 ? 'past' : d <= 3 ? 'soon' : d <= 14 ? 'near' : '';
  return `<li class="card exam ${cls}"><div class="countdown"><b>${d > 1 ? d : d === 1 ? '1' : d === 0 ? '!' : '✓'}</b><span>${d > 1 ? 'days' : d === 1 ? 'day' : d === 0 ? 'today' : 'done'}</span></div>
<div class="exam-text"><b>${esc(e.title)}</b><span class="fine">${esc(fmtDate(dayStart(e.date)))} · ${countdownText(d)}</span>${e.documentId && docById(e.documentId) ? `<button class="chip chip-btn" data-open="${esc(e.documentId)}">${icon('file', 13)}${esc(titleOf(e.documentId))}</button>` : ''}</div>
<button class="icon-btn sm" data-delplan="${esc(e.id)}" aria-label="Delete exam" title="Delete">${icon('trash', 17)}</button></li>`;
}

function todoRow(x, t) {
  const d = x.date ? daysUntil(x.date, t) : null, late = !x.done && d !== null && (d < 0 || (d === 0 && x.time && atTime(x.date, x.time) < Date.now()));
  return `<li class="todo${x.done ? ' is-done' : ''}${late ? ' is-late' : ''}"><label class="todo-check"><input type="checkbox" data-todo="${esc(x.id)}"${x.done ? ' checked' : ''}><span class="ol-mark${x.done ? ' is-done' : ''}">${x.done ? icon('check', 13, '', 3) : ''}</span></label>
<div class="todo-text"><span>${esc(x.title)}</span>${x.date ? `<span class="fine">${late ? 'Overdue · ' : ''}${esc(fmtDate(dayStart(x.date)))}${x.time ? ' ' + esc(x.time) : ''}${!x.done && d !== null && d >= 0 ? ' · ' + countdownText(d).toLowerCase() : ''}</span>` : ''}</div>
<button class="icon-btn sm" data-delplan="${esc(x.id)}" aria-label="Delete task" title="Delete">${icon('trash', 17)}</button></li>`;
}

export function viewPlanner() {
  const tab = state.planTab, t = today();
  const exams = state.plans.filter(p => p.kind === 'exam').sort(sortPlans), todos = state.plans.filter(p => p.kind === 'todo').sort(sortPlans);
  let body = '';
  if (tab === 'exams') {
    const up = exams.filter(e => daysUntil(e.date, t) >= 0), past = exams.filter(e => daysUntil(e.date, t) < 0);
    body = `${up.length ? `<ul class="exam-list">${up.map(e => examRow(e, t)).join('')}</ul>` : `<div class="empty card">${icon('calendar', 34)}<h2>No exams planned</h2><p>Add your exam dates to see a countdown and get reminders a week and a day before.</p></div>`}
<section class="card"><h2 class="h2">${icon('plus', 20)}Add an exam</h2>
<label class="field"><span>Exam</span><input class="input" id="pl-title" placeholder="e.g. Fire Safety semester exam" maxlength="120"></label>
<div class="field-row"><label class="field"><span>Date</span><input class="input" type="date" id="pl-date" min="${t}"></label><label class="field"><span>Document (optional)</span><select class="input select" id="pl-doc">${docOptions(state.doc || '')}</select></label></div>
<button class="btn primary" data-action="planAdd" data-kind="exam">${icon('plus', 18)}Add exam</button></section>
${past.length ? `<h2 class="section-h">Past exams</h2><ul class="exam-list">${past.map(e => examRow(e, t)).join('')}</ul>` : ''}`;
  } else if (tab === 'study') {
    const up = exams.filter(e => daysUntil(e.date, t) >= 1), sps = state.plans.filter(p => p.kind === 'studyplan' && p.plan);
    for (const rec of sps) { const a = adjustPlan(rec.plan, t); if (a !== rec.plan) { rec.plan = a; savePlan(rec).catch(() => {}); } }
    const cur = sps.find(p => p.id === state.spSel) || sps[0];
    const kindLbl = { learn: 'Learn', review: 'Review', revise: 'Revise', test: 'Test' };
    body = `<section class="card"><h2 class="h2">${icon('route', 20)}Exam countdown plan</h2><p class="fine">Smarty plans every day until your exam. Missed tasks move to the days that are left.</p>
${up.length ? `<div class="field-row"><label class="field"><span>Exam</span><select class="input select" id="sp-exam">${up.map(e => `<option value="${esc(e.id)}">${esc(e.title)} · ${esc(e.date)}</option>`).join('')}</select></label></div><button class="btn primary" data-action="studyPlanBuild">${icon('smarty', 18)}Make my plan</button>` : `<p class="muted">Add an exam with a future date first.</p><button class="btn outline sm" data-ptab="exams">${icon('calendar', 16)}Add an exam</button>`}</section>
${sps.length > 1 ? `<div class="chips">${sps.map(p => `<button class="chip chip-btn${p === cur ? ' is-on' : ''}" data-spsel="${esc(p.id)}">${esc(p.plan.examTitle)}</button>`).join('')}</div>` : ''}
${cur ? (() => {
    const pg = planProgress(cur.plan); return `<section class="card sp"><div class="card-head"><h2 class="h2">${esc(cur.title)}</h2><button class="icon-btn soft" data-action="studyPlanDelete" data-id="${esc(cur.id)}" aria-label="Delete plan">${icon('trash', 17)}</button></div>
<p class="fine">${pg.done} of ${pg.total} tasks done · ${plural(Math.max(0, daysUntil(cur.plan.examDate, t)), 'day')} left${cur.plan.moved ? ` · ${plural(cur.plan.moved, 'missed task')} moved forward` : ''}</p><span class="tbar good"><span style="width:${Math.max(2, pct(pg.done, pg.total))}%"></span></span>
<ol class="sp-days">${cur.plan.days.filter(d => d.date >= t).map(d => `<li class="sp-day${d.date === t ? ' is-today' : ''}"><h3>${d.date === t ? 'Today' : esc(fmtDate(dayStart(d.date)))}</h3><ul>${d.tasks.map(k => `<li><label class="sp-task${k.done ? ' is-done' : ''}"><input type="checkbox" data-sptask="${esc(k.id)}" data-spplan="${esc(cur.id)}"${k.done ? ' checked' : ''}><span class="chip sp-${k.kind}">${kindLbl[k.kind] || k.kind}</span><span>${esc(k.topic)}${k.from ? ' <span class="fine">(moved)</span>' : ''}</span><span class="fine">${k.minutes} min</span></label></li>`).join('')}</ul></li>`).join('')}</ol></section>`;
  })() : ''}`;
  } else if (tab === 'todo') {
    const open = todos.filter(x => !x.done), done = todos.filter(x => x.done);
    body = `<section class="card"><h2 class="h2">${icon('plus', 20)}Add a task or assignment</h2>
<label class="field"><span>Task</span><input class="input" id="pl-title" placeholder="e.g. Submit lab report" maxlength="160"></label>
<div class="field-row"><label class="field"><span>Due date</span><input class="input" type="date" id="pl-date"></label><label class="field"><span>Time (optional)</span><input class="input" type="time" id="pl-time"></label></div>
<button class="btn primary" data-action="planAdd" data-kind="todo">${icon('plus', 18)}Add task</button></section>
${open.length ? `<ul class="todo-list card">${open.map(x => todoRow(x, t)).join('')}</ul>` : '<p class="muted empty-line">No open tasks. Nice!</p>'}
${done.length ? `<h2 class="section-h">Done <span class="count">${done.length}</span></h2><ul class="todo-list card">${done.slice(0, 30).map(x => todoRow(x, t)).join('')}</ul>` : ''}`;
  } else {
    const g = state.goals, r = state.remind, perm = state.notifPerm;
    const week = lastDays(7, t).reduce((s, d) => s + minutesOn(d), 0);
    body = `<section class="card"><h2 class="h2">${icon('target', 20)}Goals</h2>
<div class="goal"><div class="topic-row"><span>Today: ${fmtMin(minutesOn(t))} of ${fmtMin(g.dailyMinutes)}</span><b>${pct(minutesOn(t), g.dailyMinutes)}%</b></div><span class="tbar good"><span style="width:${Math.min(100, Math.max(2, pct(minutesOn(t), g.dailyMinutes)))}%"></span></span></div>
<div class="goal"><div class="topic-row"><span>Last 7 days: ${fmtMin(week)} of ${fmtMin(g.weeklyMinutes)}</span><b>${pct(week, g.weeklyMinutes)}%</b></div><span class="tbar mid"><span style="width:${Math.min(100, Math.max(2, pct(week, g.weeklyMinutes)))}%"></span></span></div>
<div class="goal"><div class="topic-row"><span>Flashcards today: ${dayRow(t).reviews || 0} of ${g.dailyCards}</span><b>${pct(dayRow(t).reviews || 0, g.dailyCards)}%</b></div><span class="tbar good"><span style="width:${Math.min(100, Math.max(2, pct(dayRow(t).reviews || 0, g.dailyCards)))}%"></span></span></div>
<div class="field-row three"><label class="field"><span>Minutes a day</span><input class="input" type="number" min="5" max="720" step="5" data-goal="dailyMinutes" value="${g.dailyMinutes}"></label><label class="field"><span>Minutes a week</span><input class="input" type="number" min="10" max="5000" step="10" data-goal="weeklyMinutes" value="${g.weeklyMinutes}"></label><label class="field"><span>Cards a day</span><input class="input" type="number" min="1" max="500" data-goal="dailyCards" value="${g.dailyCards}"></label></div>
<p class="fine">Study time counts focus-timer blocks and time spent reading sections.</p></section>
<section class="card"><h2 class="h2">${icon('bell', 20)}Reminders</h2>
${perm === 'granted' ? `<div class="status ok">${icon('checkCircle', 20)}<p>Notifications are allowed${isNative() ? '' : ' (they appear while this page is open)'}.</p></div>`
      : perm === 'unsupported' ? `<div class="status warn">${icon('info', 20)}<p>This browser can’t show notifications. Reminders work in the Android app.</p></div>`
        : `<div class="status warn">${icon('bellOff', 20)}<div><p>${perm === 'denied' ? 'Notifications are blocked. Allow them for Prvlar in your phone’s Settings › Apps › Notifications.' : 'Allow notifications to get reminders.'}</p>${perm === 'denied' ? '' : `<button class="btn primary sm" data-action="allowNotif">${icon('bell', 17)}Allow notifications</button>`}</div></div>`}
${perm === 'granted' && state.exactPerm === 'denied' ? `<div class="status warn">${icon('info', 20)}<div><p>On-time reminders are off, so Android may deliver reminders a few minutes late.</p><button class="btn primary sm" data-action="allowExact">${icon('bell', 17)}Allow on-time reminders</button></div></div>` : ''}
<label class="toggle-row"><span><b>Daily study reminder</b><span>Every day at the time below.</span></span><input type="checkbox" data-remind="daily"${r.daily ? ' checked' : ''}><span class="switch${r.daily ? ' is-on' : ''}" aria-hidden="true"><span></span></span></label>
<label class="field"><span>Reminder time</span><input class="input" type="time" id="remind-time" value="${esc(r.time)}"></label>
<label class="toggle-row"><span><b>Weekly report</b><span>Sunday 18:00: your study time, cards and tests this week.</span></span><input type="checkbox" data-remind="weekly"${r.weekly ? ' checked' : ''}><span class="switch${r.weekly ? ' is-on' : ''}" aria-hidden="true"><span></span></span></label>
<label class="toggle-row"><span><b>Exam reminders</b><span>A week before, a day before and on the morning of each exam.</span></span><input type="checkbox" data-remind="exams"${r.exams ? ' checked' : ''}><span class="switch${r.exams ? ' is-on' : ''}" aria-hidden="true"><span></span></span></label>
<label class="toggle-row"><span><b>Task reminders</b><span>At the due time, or 9:00 on the due day.</span></span><input type="checkbox" data-remind="todos"${r.todos ? ' checked' : ''}><span class="switch${r.todos ? ' is-on' : ''}" aria-hidden="true"><span></span></span></label></section>`;
  }
  return `${backHead('Planner')}<div class="view narrow">${seg('ptab', tab, [['exams', 'Exams', 'calendar'], ['study', 'Study plan', 'route'], ['todo', 'To-do', 'todo'], ['goals', 'Goals', 'target']])}<div class="plan-body">${body}</div></div>`;
}

/* ---------- focus timer & music ---------- */
export const PHASES = { focus: 'Focus', short: 'Short break', long: 'Long break' };
export const phaseMs = ph => (ph === 'focus' ? state.focusPrefs.focus : ph === 'short' ? state.focusPrefs.short : state.focusPrefs.long) * 60000;
export const focusLeft = () => { const r = state.focusRun; return r.running ? Math.max(0, r.endsAt - Date.now()) : r.left ?? phaseMs(r.phase === 'idle' ? 'focus' : r.phase); };
export const saveRun = () => writeJSON('prvlar-focus-run', state.focusRun);

export async function addMinutes(documentId, minutes, kind) {
  const day = today();
  let s;
  if (kind === 'reading') {
    const id = `read:${documentId || 'none'}:${day}`;
    s = state.sessions.find(x => x.id === id) || { id, documentId: documentId || null, day, kind, minutes: 0, start: Date.now() };
    s.minutes += minutes;
  } else s = { id: uuid(), documentId: documentId || null, day, kind, minutes, start: Date.now() - minutes * 60000 };
  state.sessions = [...state.sessions.filter(x => x.id !== s.id), s];
  await saveSession(s);
}

export function focusStart(phase = state.focusRun.phase === 'idle' ? 'focus' : state.focusRun.phase) {
  const r = state.focusRun, len = r.phase === phase && r.left ? r.left : phaseMs(phase);
  Object.assign(r, { phase, running: true, endsAt: Date.now() + len, left: null, docId: r.docId === undefined ? state.doc : r.docId });
  if (phase === 'focus' && !r.blockStart) r.blockStart = Date.now();
  saveRun();
  scheduleFocusEnd(r.endsAt, phase === 'focus' ? 'Focus block done' : 'Break over', phase === 'focus' ? 'Time for a break. Open Prvlar.' : 'Ready for the next focus block?');
  if (phase === 'focus' && state.focusPrefs.sound !== 'off') playAmbient(state.focusPrefs.sound, state.focusPrefs.volume, { sleepMin: state.focusPrefs.sleep });
  if (phase !== 'focus' && state.focusPrefs.stopAtEnd) stopAmbient(true);
  musicTimer(phase === 'focus' ? 'focus-start' : 'break');
}

export function focusPause() {
  const r = state.focusRun; if (!r.running) return;
  r.left = Math.max(0, r.endsAt - Date.now()); r.running = false; saveRun(); cancelFocusEnd(); stopAmbient(); musicTimer('pause');
}

export async function logFocus(fullBlock) {
  const r = state.focusRun; if (r.phase !== 'focus') return 0;
  const spent = fullBlock ? phaseMs('focus') : phaseMs('focus') - focusLeft();
  const min = Math.floor(spent / 60000);
  r.blockStart = 0;
  if (min >= 1) await addMinutes(r.docId || null, min, 'focus');
  return min;
}

export async function focusComplete() {
  const r = state.focusRun, was = r.phase, endedAt = r.endsAt || Date.now();
  let min = 0;
  if (was === 'focus') min = await logFocus(true);
  const n = nextPhase(was, r.cycle || 0, { longEvery: state.focusPrefs.longEvery });
  Object.assign(r, { phase: n.phase, cycle: n.cycle, running: false, left: null, endsAt: 0 });
  if (state.focusPrefs.stopAtEnd || was !== 'focus') stopAmbient(true);
  if (was === 'focus') musicTimer('break');
  chime(was === 'focus');
  const msg = was === 'focus' ? `Focus block done: ${fmtMin(min)} logged. Take a ${n.phase === 'long' ? 'long ' : ''}break (${fmtMin(phaseMs(n.phase) / 60000)}).` : 'Break over. Ready for the next focus block?';
  state.notice = msg; notifyNow(was === 'focus' ? 'Focus block done' : 'Break over', msg);
  if (state.focusPrefs.autoNext) {
    focusStart(n.phase);
    const late = Math.max(0, Date.now() - endedAt);
    if (late) { r.endsAt -= late; if (r.endsAt <= Date.now()) { Object.assign(r, { running: false, left: null, endsAt: 0 }); stopAmbient(); cancelFocusEnd(); } else scheduleFocusEnd(r.endsAt, r.phase === 'focus' ? 'Focus block done' : 'Break over', 'Open Prvlar.'); saveRun(); }
  } else saveRun();
  render();
}

export function tickFocus() {
  const r = state.focusRun;
  if (r.running && Date.now() >= r.endsAt) { focusComplete().catch(fail); return; }
  if (r.phase === 'idle' && !r.running) return;
  const left = focusLeft(), txt = fmtTime(left);
  const t = document.getElementById('focus-time'); if (t) t.textContent = txt;
  const arc = document.getElementById('focus-arc');
  if (arc) { const c = 2 * Math.PI * 92; arc.setAttribute('stroke-dashoffset', (c * (1 - left / phaseMs(r.phase === 'idle' ? 'focus' : r.phase))).toFixed(2)); }
  document.querySelectorAll('[data-focus-badge]').forEach(b => { b.textContent = txt; });
}

let lastInput = Date.now(), readMs = 0;
export function initReadingTracker() {
  ['pointerdown', 'keydown', 'scroll', 'touchstart', 'wheel'].forEach(ev => window.addEventListener(ev, () => { lastInput = Date.now(); }, { passive: true, capture: true }));
}
export function tickReading() {
  if (state.view !== 'section' || !state.doc || document.hidden) return;
  if (Date.now() - lastInput > 180000 && !state.speaking) return;
  if (state.focusRun.running && state.focusRun.phase === 'focus') return;
  readMs += 1000;
  if (readMs >= 60000) { readMs = 0; addMinutes(state.doc, 1, 'reading').catch(() => {}); }
}

const nextIndex = q => q.items.length ? (q.at + 1) % q.items.length : -1;
const prevIndex = q => q.items.length ? (q.at - 1 + q.items.length) % q.items.length : -1;

export function musicCardHTML() {
  const src = music.source, q = music.q, sp = music.spotify;
  const spot = `<form class="sp-row" data-form="spotify"><input class="input" id="sp-url" placeholder="Paste a Spotify track, album, playlist or podcast link" value="${esc(state.spInput || '')}" autocomplete="off"><button class="btn primary" type="submit">Play</button></form>
<div class="sp-curated" aria-label="Study playlists">${CURATED.map(([l, u]) => `<button class="chip-btn${sp && spotifyUri(sp) === u ? ' is-on' : ''}" data-spcur="${u}">${esc(l)}</button>`).join('')}</div>
${sp ? `<p class="fine sp-note">${icon('info', 14)} Previews only — log in for full songs. Playlists then continue to the next track and repeat.</p><div class="code-acts"><button class="btn outline sm" data-action="spLogin">Log in to Spotify</button><a class="btn ghost sm" href="${esc(spotifyUri(sp))}" data-spapp="${esc(spotifyUri(sp))}">Open in Spotify app</a></div>` : '<p class="fine">Uses Spotify’s own player. No account needed for previews.</p>'}`;
  const local = `<label class="btn outline file-btn">${icon('upload', 18)}Add music files<input type="file" accept="audio/*" multiple data-musicfiles hidden></label>
${q.items.length ? `<ol class="queue">${q.items.map((t, i) => `<li class="${i === q.at ? 'is-on' : ''}"><button class="icon-btn" data-mqplay="${i}" aria-label="Play ${esc(t.name)}">${icon(i === q.at && music.playing ? 'volume' : 'play', 18)}</button><span>${esc(t.name)}</span><button class="icon-btn" data-mqdel="${i}" aria-label="Remove ${esc(t.name)}">${icon('x', 18)}</button></li>`).join('')}</ol>
<div class="local-ctrls"><button class="icon-btn square" data-mqplay="${prevIndex(q)}" aria-label="Previous">${icon('back', 20)}</button>${music.playing ? `<button class="btn primary" data-action="musicPause">${icon('pause', 18)}Pause</button>` : `<button class="btn primary" data-action="musicPlay">${icon('play', 18)}Play</button>`}<button class="icon-btn square" data-mqplay="${nextIndex(q)}" aria-label="Next">${icon('skip', 20)}</button></div>` : '<p class="fine">Files stay on this device and play offline. The queue repeats.</p>'}`;
  return `<section class="card music-card"><h2 class="h2">${icon('listen', 20)}Music</h2><div class="music-tabs" role="tablist">${[['spotify', 'Spotify'], ['local', 'My music']].map(([k, l]) => `<button role="tab" class="chip-btn${src === k ? ' is-on' : ''}" data-msrc="${k}" aria-selected="${src === k}">${l}</button>`).join('')}</div>
${src === 'spotify' ? spot : local}<div id="music-slot"></div>
<label class="toggle-row compact"><span><b>Pause and resume with the timer</b><span>Music starts with each focus block and pauses on breaks.</span></span><input type="checkbox" class="switch" id="music-follow"${state.focusPrefs.musicFollow ? ' checked' : ''}></label></section>`;
}

export function viewFocus() {
  const r = state.focusRun, p = state.focusPrefs, ph = r.phase === 'idle' ? 'focus' : r.phase, left = focusLeft(), total = phaseMs(ph);
  const R = 92, c = 2 * Math.PI * R, t = today();
  const todayFocus = state.sessions.filter(s => s.day === t && s.kind === 'focus').reduce((a, s) => a + (Number(s.minutes) || 0), 0);
  const num = (k, label, min, max) => `<label class="field"><span>${label}</span><input class="input" type="number" min="${min}" max="${max}" data-focus="${k}" value="${p[k]}"></label>`;
  return `${backHead('Focus timer')}<div class="view narrow focus-view">
<div class="seg phase-seg">${Object.entries(PHASES).map(([k, l]) => `<button class="seg-btn${ph === k ? ' is-on' : ''}" data-phase="${k}"${r.running ? ' disabled' : ''}>${l}</button>`).join('')}</div>
<div class="focus-ring ph-${ph}"><svg viewBox="0 0 200 200" width="230" height="230" aria-hidden="true"><circle class="fr-track" cx="100" cy="100" r="${R}"/><circle class="fr-val" id="focus-arc" cx="100" cy="100" r="${R}" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${(c * (1 - left / total)).toFixed(2)}"/></svg>
<div class="fr-text"><b id="focus-time" role="timer">${fmtTime(left)}</b><span>${PHASES[ph]}${r.cycle ? ` · ${plural(r.cycle, 'block')} done` : ''}</span></div></div>
<div class="focus-actions">${r.running ? `<button class="btn primary big" data-action="focusPause">${icon('pause', 20)}Pause</button>` : `<button class="btn primary big" data-action="focusGo">${icon('play', 20)}${r.left ? 'Resume' : 'Start'}</button>`}
${r.phase !== 'idle' ? `<button class="icon-btn square" data-action="focusSkip" aria-label="Skip to the next part" title="Skip">${icon('skip', 21)}</button><button class="icon-btn square" data-action="focusStop" aria-label="Stop and reset" title="Stop">${icon('stop', 20)}</button>` : ''}</div>
<label class="field"><span>Studying (study minutes are logged to this document)</span><select class="input select" id="focus-doc">${docOptions(r.docId === undefined ? state.doc || '' : r.docId || '', 'General study')}</select></label>
<p class="fine center">Today: ${fmtMin(todayFocus)} of focus · goal ${fmtMin(state.goals.dailyMinutes)} a day</p>
<section class="card"><h2 class="h2">${icon('headphones', 20)}Focus sound</h2>
${soundSupported() ? `<div class="seg wrap">${SOUNDS.map(([k, l]) => `<button class="seg-btn${p.sound === k ? ' is-on' : ''}" data-sound="${k}">${l}</button>`).join('')}</div>
<label class="field"><span>Volume</span><input type="range" min="0" max="1" step="0.05" id="focus-vol" value="${p.volume}"></label><label class="toggle-row compact"><span><b>Stop when the focus block ends</b><span>Off: keeps playing through breaks.</span></span><input type="checkbox" class="switch" id="focus-stopend"${p.stopAtEnd ? ' checked' : ''}></label><label class="field"><span>Sleep timer</span><select class="input select" id="focus-sleep">${[[0, 'Off'], [15, '15 min'], [30, '30 min'], [60, '1 hour'], [120, '2 hours']].map(([v, l]) => `<option value="${v}"${p.sleep === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label><p class="fine">Endless and gap-free: generated by the app, so it works offline and keeps playing with the screen off.</p>` : '<p class="muted">Sound is not supported on this device.</p>'}</section>
${musicCardHTML()}
<section class="card"><h2 class="h2">${icon('settings', 20)}Timer settings</h2>
<div class="field-row"><div class="field-row">${num('focus', 'Focus (min)', 1, 180)}${num('short', 'Short break', 1, 60)}</div><div class="field-row">${num('long', 'Long break', 1, 90)}${num('longEvery', 'Long break every', 2, 12)}</div></div>
<label class="toggle-row"><span><b>Start the next part automatically</b><span>Break after each focus block, then focus again.</span></span><input type="checkbox" id="focus-auto"${p.autoNext ? ' checked' : ''}><span class="switch${p.autoNext ? ' is-on' : ''}" aria-hidden="true"><span></span></span></label>
<p class="fine">A chime plays and a notification appears when each part ends${isNative() ? ', even if the app is in the background (allow notifications in Planner › Goals)' : ''}.</p></section></div>`;
}

/* ---------- progress, living map, gaps, mission control ---------- */
function barsSVG(values, labels, { goal = 0, h = 120, unit = '' } = {}) {
  const max = Math.max(goal, ...values, 1);
  return `<svg class="bars" viewBox="0 0 ${values.length * 24} ${h + 18}" preserveAspectRatio="none" role="img" aria-label="Chart">${values.map((v, i) => { const bh = Math.round((v / max) * h); return `<rect class="bar${v ? '' : ' is-zero'}" x="${i * 24 + 4}" y="${h - Math.max(bh, 2)}" width="16" height="${Math.max(bh, 2)}" rx="3"><title>${esc(labels[i])}: ${v}${unit}</title></rect><text x="${i * 24 + 12}" y="${h + 14}" text-anchor="middle">${esc(String(labels[i]).slice(0, 3))}</text>`; }).join('')}${goal ? `<line class="goal-line" x1="0" x2="${values.length * 24}" y1="${h - Math.round(goal / max * h)}" y2="${h - Math.round(goal / max * h)}"/>` : ''}</svg>`;
}

export const recAction = r => r.kind === 'cards' ? `data-review="${esc(r.documentId || '')}"` : r.kind === 'errors' ? 'data-view="errors"' : r.kind === 'test' && r.documentId ? `data-rec-test="${esc(r.documentId)}"` : r.kind === 'test' ? 'data-view="test"' : r.kind === 'weak' ? `data-rec-topic="${esc(r.documentId)}::${esc(r.topic)}"` : `data-open="${esc(r.documentId)}"`;
const recIcon = { cards: 'cards', weak: 'target', study: 'read', test: 'test', errors: 'alert' };
const recList = list => `<ul class="rec-list">${list.map(r => `<li><button class="rec" ${recAction(r)}><span class="feature-icon f-${r.kind === 'cards' ? 'amber' : r.kind === 'weak' || r.kind === 'errors' ? 'red' : r.kind === 'test' ? 'green' : 'blue'}">${icon(recIcon[r.kind] || 'bulb', 20)}</span><span class="lr-text"><b>${esc(r.title)}</b><span>${esc(r.why)}</span></span>${icon('chevR', 20)}</button></li>`).join('')}</ul>`;
const ymdOf = v => { const d = new Date(v || 0); return isNaN(d) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function thisWeek() { return weeklyReport({ today: today(), day: d => ({ minutes: minutesOn(d), reviews: dayRow(d).reviews || 0 }), tests: state.attempts.map(a => ymdOf(a.submittedAt)), streak: progressStats().current }); }
function weeklyCard() {
  const w = thisWeek(), due = dueQueue(state.cards || []).length;
  return `<section class="card weekly"><h2 class="h2">${icon('chart', 20)}This week</h2><div class="stats3"><div class="stat"><b>${fmtMin(w.minutes)}</b><span>Study time</span></div><div class="stat"><b>${w.reviews}</b><span>Cards reviewed</span></div><div class="stat"><b>${w.tests}</b><span>Tests taken</span></div></div>
<p class="fine">${w.activeDays} of 7 days active · streak ${plural(w.streak, 'day')}${w.change !== null ? ` · ${w.change >= 0 ? '+' : ''}${w.change}% vs last week` : ''}</p>
${due ? `<button class="btn primary sm" data-view="cards">${icon('cards', 16)}${plural(due, 'card')} due today</button>` : ''}</section>`;
}
function themeBanner(s) {
  return `<section class="th-only th-banner"><div class="th-banner-art" aria-hidden="true"></div><div class="th-avatar" aria-hidden="true"></div><h2>Level ${s.lvl.level} scholar</h2><div class="th-stats"><div><b>${s.xp}</b><span>XP</span></div><div><b>${s.current}</b><span>Day streak</span></div><div><b>${s.reviews}</b><span>Cards</span></div></div></section>`;
}

export function docModel(doc) {
  const ol = outline(doc), { nodes, conceptOf } = conceptNodes(ol);
  const stored = Array.isArray(doc.prereqs) ? doc.prereqs.filter(e => nodes.some(n => n.id === e.from) && nodes.some(n => n.id === e.to)) : [];
  const edges = graphEdges(nodes, stored), inferred = !stored.length;
  const results = conceptResults(state.attempts, doc.id, src => { const n = nodeForSource(doc, src); return n ? conceptOf(n.id) : null; });
  const cards = (state.cards || []).filter(c => c.documentId === doc.id && c.nodeId).map(c => ({ ...c, nodeId: conceptOf(c.nodeId) }));
  const read = [...new Set((state.visited[doc.id] || []).map(conceptOf).filter(Boolean))];
  const mastery = conceptMastery({ nodes, results, cards, read });
  return { nodes, edges, inferred, results, mastery, next: recommendNext(nodes, edges, mastery), check: validateGraph({ nodes, edges }) };
}

const pickDoc = id => `<label class="field"><span>Document</span><select class="input select" id="lm-doc">${state.docs.map(d => `<option value="${esc(d.id)}"${d.id === id ? ' selected' : ''}>${esc(docTitle(d))}</option>`).join('')}</select></label>`;
const LEVEL = { strong: 'Strong', learning: 'Learning', weak: 'Weak', new: 'Not started' };

export function viewLiveMap() {
  const doc = curDoc(); if (!doc) return `${backHead('Living Map')}<div class="view narrow">${noDocs('The Living Map shows how well you know each concept in a document.')}</div>`;
  const m = docModel(doc), title = id => m.nodes.find(n => n.id === id)?.title || '';
  const needs = id => m.edges.filter(e => e.from === id).map(e => title(e.to));
  const chip = n => {
    const x = m.mastery.get(n.id), nx = m.next?.id === n.id;
    return `<li><button class="lm-node lv-${x.level}${nx ? ' is-next' : ''}" data-docnode="${esc(doc.id)}:${esc(n.id)}" aria-label="${esc(n.title)}: ${LEVEL[x.level]}${x.mastery === null ? '' : ', ' + x.mastery + '% mastery'}${nx ? ', recommended next' : ''}"><span class="lm-t">${esc(n.title)}</span><span class="lm-m">${x.mastery === null ? 'Not started' : x.mastery + '%'}${nx ? ` · ${icon('target', 13)} Next` : ''}</span>${needs(n.id).length ? `<span class="lm-need">Needs: ${esc(needs(n.id).join(', '))}</span>` : ''}</button></li>`;
  };
  const tops = m.nodes.filter(n => !n.parent);
  const issues = m.check.issues.filter(i => i.type !== 'orphan');
  return `${backHead('Living Map')}<div class="view narrow livemap">${state.docs.length > 1 ? pickDoc(doc.id) : ''}
${m.next ? `<section class="card lm-next">${icon('target', 22)}<div><b>Study next: ${esc(m.next.title)}</b><p class="fine">${m.next.reason === 'weak' ? 'Your test answers show this is weak' : m.next.reason === 'not started' ? 'Not started yet, and its prerequisites are in place' : 'Still learning'}.</p></div><button class="btn primary sm" data-docnode="${esc(doc.id)}:${esc(m.next.id)}">${icon('study', 16)}Open</button></section>` : `<section class="card"><p>${icon('checkCircle', 18)} Every concept here is strong. Try a practice test to confirm.</p></section>`}
<div class="lm-legend" aria-label="Legend">${Object.entries(LEVEL).map(([k, v]) => `<span class="lm-key lv-${k}">${v}</span>`).join('')}</div>
<p class="fine">${m.inferred ? `${icon('info', 14)} Prerequisites are <b>inferred from document order</b> (an earlier section in the same chapter comes first).` : `${icon('smarty', 14)} Prerequisites suggested by Smarty and checked for loops.`} Mastery comes only from your marked test answers and flashcard reviews; sections you have only read show 10%.</p>
<div class="row"><button class="btn outline sm" data-action="findPrereqs">${icon('smarty', 16)}Find prerequisites with Smarty</button>${!m.inferred ? `<button class="btn outline sm" data-action="resetPrereqs">${icon('route', 16)}Use document order</button>` : ''}</div>
${issues.length ? `<div class="status warn">${icon('info', 18)}<p>${plural(issues.length, 'map problem')} found (for example ${esc(issues[0].type.replace(/-/g, ' '))}).</p></div>` : ''}
${tops.map(t => { const kids = m.nodes.filter(n => n.parent === t.id); return `<section class="card lm-group"><h2 class="h2">${esc(t.title)}</h2><ul class="lm-nodes">${(kids.length ? [t, ...kids] : [t]).map(chip).join('')}</ul></section>`; }).join('')}</div>`;
}

export function viewGaps() {
  const doc = curDoc(); if (!doc) return `${backHead('Knowledge gaps')}<div class="view narrow">${noDocs('Take a practice test on a document, and Smarty finds the concept behind your mistakes.')}</div>`;
  const m = docModel(doc), title = id => m.nodes.find(n => n.id === id)?.title || id;
  const prereq = {}; for (const e of m.edges) (prereq[title(e.from)] ||= []).push(title(e.to));
  const g = findGaps(m.results.map(r => ({ topic: title(r.nodeId), awarded: r.awarded, marks: r.marks })), prereq);
  const idOf = t => m.nodes.find(n => n.title === t)?.id;
  return `${backHead('Knowledge gaps')}<div class="view narrow gaps">${state.docs.length > 1 ? pickDoc(doc.id) : ''}
${!m.results.length ? `<div class="empty card">${icon('test', 34)}<h2>No marked answers yet</h2><p>Take a practice test on this document. The detector uses your real marks, never guesses.</p><button class="btn primary" data-view="test">${icon('test', 18)}Start a practice test</button></div>`
    : !g.weak.length ? `<section class="card"><p>${icon('checkCircle', 18)} No weak topics in your marked answers (all at 60% or more).</p></section>`
      : `${g.roots.length ? `<h2 class="section-h">${icon('crosshair', 20)}Root causes</h2>${g.roots.map(r => `<section class="card gap-root"><p class="gap-say">${esc(gapSentence(r))}</p><p class="fine">${r.tested ? `Your score on ${esc(r.concept)}: ${Math.round(r.score * 100)}%.` : `${esc(r.concept)} has not been tested yet.`} Explains ${plural(r.explains.length, 'weak topic')}.${m.inferred ? ' Links inferred from document order.' : ''}</p>${idOf(r.concept) ? `<button class="btn primary sm" data-docnode="${esc(doc.id)}:${esc(idOf(r.concept))}">${icon('study', 16)}Revise ${esc(r.concept)}</button>` : ''}</section>`).join('')}` : `<p class="muted">The weak topics below do not share a weak prerequisite, so revise them directly.</p>`}
<h2 class="section-h">Weak topics</h2><ul class="list card">${g.weak.map(w => `<li class="topic-row"><span>${esc(w.topic)}</span><b>${Math.round(w.score * 100)}%</b></li>`).join('')}</ul>`}</div>`;
}

export function viewMission() {
  const doc = curDoc(), t = today();
  const exam = state.plans.filter(p => p.kind === 'exam' && p.date >= t).sort(sortPlans)[0] || null;
  const due = dueQueue(state.cards || []).length;
  if (!doc) return `${backHead('Mission Control')}<div class="view narrow">${noDocs('Mission Control plans your next study step from your own documents, tests and flashcards.')}</div>`;
  const m = docModel(doc), mc = missionControl({ nodes: m.nodes, edges: m.edges, mastery: m.mastery, dueCards: due, minutesToday: minutesOn(t), goalMinutes: state.goals.dailyMinutes, exam });
  const act = x => x.kind === 'cards' ? `data-view="cards"` : `data-docnode="${esc(doc.id)}:${esc(x.nodeId)}"`;
  return `${backHead('Mission Control')}<div class="view narrow mission">${state.docs.length > 1 ? pickDoc(doc.id) : ''}
${mc.mission ? `<section class="card mc-hero">${icon('rocket', 26)}<div><span class="fine">Next mission</span><h2 class="h2">${esc(mc.mission.label)}</h2><p class="fine">About ${fmtMin(mc.mission.minutes)}</p></div><button class="btn primary" ${act(mc.mission)}>${icon('play', 18)}Start</button></section>` : `<section class="card"><p>${icon('checkCircle', 18)} Nothing urgent. Take a practice test to find what to work on.</p></section>`}
<section class="stats3"><div class="stat"><b>${mc.mastery === null ? '–' : mc.mastery + '%'}</b><span>${mc.mastery === null ? 'Mastery (no marked answers yet)' : `Mastery (${mc.measured} of ${mc.total} concepts measured)`}</span></div><div class="stat"><b>${mc.dueCards}</b><span>Cards due</span></div><div class="stat"><b>${fmtMin(mc.minutesToday)}</b><span>${mc.goalLeft ? fmtMin(mc.goalLeft) + ' left of today’s goal' : 'Today’s goal met'}</span></div></section>
${exam ? `<p class="fine">${icon('calendar', 14)} ${esc(exam.title)} in ${plural(daysUntil(exam.date, t), 'day')}.</p>` : ''}
${mc.sequence.length ? `<section class="card"><h2 class="h2">Today’s sequence · ${fmtMin(mc.minutes)}</h2><ol class="mc-seq">${mc.sequence.map(x => `<li><button class="link-btn" ${act(x)}>${esc(x.label)}</button><span class="fine">${fmtMin(x.minutes)}</span></li>`).join('')}</ol></section>` : ''}
<section class="card"><h2 class="h2">Weak concepts</h2>${mc.weak.length ? `<ul class="list">${mc.weak.map(w => `<li class="topic-row"><span>${esc(w.title)}</span><b>${w.mastery}%</b></li>`).join('')}</ul>` : '<p class="muted">None measured as weak.</p>'}<div class="row"><button class="btn outline sm" data-view="livemap">${icon('map', 16)}Living Map</button><button class="btn outline sm" data-view="gaps">${icon('crosshair', 16)}Knowledge gaps</button></div></section></div>`;
}

export function viewProgress() {
  const s = progressStats(), t = today(), days = lastDays(14, t), mins = days.map(minutesOn);
  const labels = days.map(d => new Date(dayStart(d)).toLocaleDateString(undefined, { weekday: 'short' }));
  const perDoc = state.docs.map(d => ({ d, m: state.sessions.filter(x => x.documentId === d.id).reduce((a, x) => a + (Number(x.minutes) || 0), 0) })).filter(x => x.m > 0).sort((a, b) => b.m - a.m);
  const general = state.sessions.filter(x => !x.documentId || !docById(x.documentId)).reduce((a, x) => a + (Number(x.minutes) || 0), 0);
  const maxDoc = Math.max(1, ...perDoc.map(x => x.m), general);
  const tests = state.attempts.slice(0, 12).reverse(), avg = state.attempts.length ? Math.round(state.attempts.reduce((a, x) => a + pctOf(x), 0) / state.attempts.length) : null;
  const correct = state.days.reduce((a, d) => a + (d.correct || 0), 0), weak = weakAll().slice(0, 6), recs = recommendations(), earned = new Set(earnedBadges(s).map(b => b.id));
  return `${backHead('Progress')}<div class="view narrow progress">
${themeBanner(s)}
${weeklyCard()}
<section class="card level-card"><div class="level-top"><div class="level-badge"><span>Level</span><b>${s.lvl.level}</b></div><div class="level-text"><b>${s.xp} XP</b><span class="fine">${s.lvl.need - s.lvl.into} XP to level ${s.lvl.level + 1}</span><span class="meter"><span style="width:${pct(s.lvl.into, s.lvl.need)}%"></span></span></div>
<div class="streak${s.today ? ' is-lit' : ''}">${icon('flame', 26)}<b>${s.current}</b><span>day streak</span></div></div>
<p class="fine">Best streak ${plural(s.longest, 'day')}. XP: 1 per study minute, 2 per flashcard, 5 per section, and up to 20 per test.</p></section>
${recs.length ? `<h2 class="section-h">${icon('bulb', 20)}What to revise next</h2>${recList(recs)}` : ''}
<section class="stats3"><div class="stat"><b>${fmtMin(minutesOn(t))}</b><span>Today (goal ${fmtMin(state.goals.dailyMinutes)})</span></div><div class="stat"><b>${(s.minutes / 60).toFixed(1)} h</b><span>Studied in total</span></div><div class="stat"><b>${avg === null ? '–' : avg + '%'}</b><span>Test average</span></div></section>
<section class="card"><h2 class="h2">${icon('chart', 20)}Minutes studied, last 14 days</h2>${barsSVG(mins, labels, { goal: state.goals.dailyMinutes, unit: ' min' })}<p class="fine">The line is your daily goal.</p></section>
<section class="card topics"><h2>Time per document</h2>${perDoc.length || general ? `<ul>${perDoc.map(x => `<li><div class="topic-row"><span>${esc(docTitle(x.d))}</span><b>${fmtMin(x.m)}</b></div><span class="tbar good"><span style="width:${Math.max(2, pct(x.m, maxDoc))}%"></span></span></li>`).join('')}${general ? `<li><div class="topic-row"><span>General study</span><b>${fmtMin(general)}</b></div><span class="tbar mid"><span style="width:${Math.max(2, pct(general, maxDoc))}%"></span></span></li>` : ''}</ul>` : '<p class="muted">Use the focus timer or read a section to log study time.</p>'}</section>
<section class="card"><h2 class="h2">${icon('trend', 20)}Test scores</h2>${tests.length ? barsSVG(tests.map(pctOf), tests.map(a => fmtDate(a.submittedAt)), { unit: '%' }) + `<p class="fine">Your last ${plural(tests.length, 'test')}, oldest on the left. Best ${s.bestPercent}%.</p>` : '<p class="muted">No tests yet.</p>'}
<div class="stats3 inner"><div class="stat"><b>${s.reviews}</b><span>Cards reviewed</span></div><div class="stat"><b>${s.reviews ? pct(correct, s.reviews) + '%' : '–'}</b><span>Remembered</span></div><div class="stat"><b>${openErrors().length}</b><span>Mistakes to retry</span></div></div></section>
<section class="card topics"><h2>Weak sections</h2>${weak.length ? `<ul>${weak.map(w => `<li><button class="topic-btn" data-rec-topic="${esc(w.docId)}::${esc(w.topic)}"><div class="topic-row"><span>${esc(w.topic)} <span class="fine">· ${esc(titleOf(w.docId))}</span></span><b>${w.percent}%</b></div><span class="tbar ${w.percent >= 50 ? 'mid' : 'low'}"><span style="width:${Math.max(2, w.percent)}%"></span></span></button></li>`).join('')}</ul>` : '<p class="muted">Topics where you score under 70% across your tests appear here.</p>'}</section>
<h2 class="section-h">${icon('award', 20)}Badges <span class="count">${earned.size}/${BADGES.length}</span></h2>
<ul class="badges">${BADGES.map(b => `<li class="badge${earned.has(b.id) ? ' is-on' : ''}"><span class="badge-icon">${icon(earned.has(b.id) ? b.icon : 'lock', 22)}</span><b>${esc(b.label)}</b><span>${esc(b.desc)}</span></li>`).join('')}</ul></div>`;
}
