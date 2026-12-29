import { STEPS, MODES, LANGS, HINT_LADDER, HINT_LABEL, nextHint, CONCEPTS, PROBLEMS, TOPICS, problemsBy, starter, snake, parseTests, formatTests, problemTests, grade, normalizeReview, codeTrace, suggestProblem } from '../../code/code.js';
import { runJS, runPy, runRemote } from '../../code/coderun.js';
import { mountEditor } from '../../code/editor.js';
import { codePlan, codeTests, codeReview, codeExplain, codeLesson, codeSimulate, interviewProblem } from '../../ai/ai.js';
import { emptyProfile, weakTopics as tutorWeak, levelFor as tutorLevel } from '../../ai/tutor.js';
import { icon } from '../../core/icons.js';
import {
  app, state, ui, esc, backHead, fmtAnswer, aiAvailable, requireAi,
  userStream, readJSON, writeJSON, render, toast
} from '../context.js';
import { smartyAi, recordTrace } from './smarty.js';

export const runnerCfg = () => readJSON('prvlar-runner', { url: '', key: '' });

export function codeState() {
  if (!state.code) {
    const saved = readJSON('prvlar-code', {}), p = PROBLEMS.find(x => x.id === saved.pid) || PROBLEMS[0], lang = saved.lang || (userStream() === 'cs' ? 'python' : 'javascript');
    state.code = { mode: saved.mode || 'solve', lang, pid: p.id, problem: p, step: 'plan', src: saved.src || starter(p, lang), tests: formatTests(problemTests(p)), hint: '', hintsUsed: 0, topic: '', level: '' };
  }
  return state.code;
}
export const saveCode = () => { const c = state.code; writeJSON('prvlar-code', { mode: c.mode, lang: c.lang, pid: c.pid, src: c.src }); };
export function loadProblem(p) { const c = codeState(); Object.assign(c, { pid: p.id, problem: p, src: starter(p, c.lang), tests: formatTests(problemTests(p)), step: 'plan', plan: null, review: null, run: null, hint: '', hintsUsed: 0, saved: false, startedAt: Date.now() }); saveCode(); }
const codeAi = () => { requireAi('use Smarty Code'); return smartyAi(); };

function runRows(run) {
  if (!run) return '';
  if (run.error) return `<div class="status bad" role="alert">${icon('xCircle', 20)}<pre class="code-err">${esc(run.error)}</pre></div>`;
  const g = run.grade;
  return `<div class="run-head">${run.simulated ? `<span class="chip warn">${icon('info', 13)} Simulated — the AI traced your code by hand; it was not run</span>` : `<span class="chip">${icon('terminal', 13)} Ran on ${run.where}</span>`}<b>${g.passed}/${g.total} tests pass</b></div>
<table class="run-table"><thead><tr><th>Input</th><th>Expected</th><th>Got</th><th></th></tr></thead><tbody>${g.rows.map(r => `<tr class="${r.pass ? 'ok' : 'bad'}"><td><code>${esc(r.args.map(a => JSON.stringify(a)).join(', '))}</code></td><td><code>${esc(JSON.stringify(r.expected))}</code></td><td><code>${esc(r.error || JSON.stringify(r.got))}</code></td><td>${r.pass ? icon('check', 16) : icon('x', 16)}<span class="sr-only">${r.pass ? 'pass' : 'fail'}</span></td></tr>`).join('')}</tbody></table>${run.out?.length ? `<details><summary>Printed output</summary><pre class="code-out">${esc(run.out.join('\n'))}</pre></details>` : ''}${run.notes ? `<p class="fine">${esc(run.notes)}</p>` : ''}`;
}

export async function runCode() {
  const c = codeState(), { tests, errors } = parseTests(c.tests);
  if (errors.length) { c.run = { error: errors.join('\n') }; return render(); }
  if (!tests.length) { c.run = { error: 'Add at least one test case in the Test first step.' }; return render(); }
  state.busy = 'code-run'; render();
  try {
    let r, where = 'this device', simulated = false;
    if (c.lang === 'javascript') r = await runJS(c.src, c.problem.fn, tests);
    else if (c.lang === 'python') r = await runPy(c.src, c.problem.fn, tests);
    else if (runnerCfg().url) { r = await runRemote(runnerCfg(), c.src, c.lang, tests); where = 'your code runner'; }
    else if (aiAvailable()) { r = await codeSimulate(codeAi(), { lang: LANGS[c.lang].label, code: c.src, tests }); simulated = true; }
    else r = { error: `${LANGS[c.lang].label} can't run on the phone. Add a code runner in Settings › AI, or set up the AI helper for a simulated dry run.` };
    c.run = r.error ? { error: r.error } : { grade: grade(tests, r.results), out: r.out, notes: r.notes, simulated, where };
    if (!r.error && c.step === 'code') c.step = 'verify';
  } catch (e) { c.run = { error: e.message }; } finally { state.busy = ''; render(); }
}

export async function codeAsk(kind) {
  const c = codeState(); if (!aiAvailable()) return toast('Set up the AI helper in Settings first.', 'warn');
  state.busy = 'code-' + kind; render();
  const P = state.learner || emptyProfile(), level = tutorLevel(P), task = c.problem ? `${c.problem.title}: ${c.problem.text}` : '';
  try {
    if (kind === 'plan') c.plan = await codePlan(codeAi(), { task, lang: LANGS[c.lang].label, level });
    else if (kind === 'tests') { const t = await codeTests(codeAi(), { task, fn: c.problem.fn, params: c.problem.params, level }); if (t.length) c.tests = formatTests(t); }
    else if (kind === 'review') { c.review = normalizeReview(await codeReview(codeAi(), { task: c.mode === 'debug' ? 'Find and fix the bug. ' + (c.bug || '') : task, lang: LANGS[c.lang].label, code: c.src, results: c.run?.grade ? c.run.grade.rows.map(r => `${JSON.stringify(r.args)} expected ${JSON.stringify(r.expected)} got ${r.error || JSON.stringify(r.got)}`).join('\n') : '', level })); c.hint = ''; }
    else if (kind === 'explain') c.explain = await codeExplain(codeAi(), { lang: LANGS[c.lang].label, code: c.src, level });
    else if (kind === 'lesson') { c.lesson = await codeLesson(codeAi(), { concept: c.concept || 'Recursion', lang: LANGS[c.lang].label, level }); }
    else if (kind === 'interview') { const p = await interviewProblem(codeAi(), { topic: c.topic || TOPICS[0], level: c.level || 'medium' }); loadProblem(p || suggestProblem(tutorWeak(P).map(t => t.name))); c.interviewAt = Date.now(); }
  } catch (e) { toast(e.message, 'error'); } finally { state.busy = ''; render(); }
}

export async function codeRemember() {
  const c = codeState(); if (c.saved) return;
  const trace = codeTrace({ problem: c.problem, lang: c.lang, grade: c.run?.grade, review: c.review, hintsUsed: c.hintsUsed });
  await recordTrace(trace); c.saved = true; c.done = [...new Set([...(c.done || []), c.pid])]; render();
}

const editorHTML = c => `<div class="code-bar"><label><span class="sr-only">Language</span><select class="input select" id="clang">${Object.entries(LANGS).map(([k, v]) => `<option value="${k}"${c.lang === k ? ' selected' : ''}>${v.label}${v.run === 'remote' ? (runnerCfg().url ? ' (your runner)' : ' (simulated)') : ''}</option>`).join('')}</select></label><button class="btn ghost sm" data-action="codeReset">${icon('restore', 16)}Starter code</button></div>
<div class="cm-host" id="cm-host"><textarea class="input mono cm-fallback" id="csrc" rows="12" spellcheck="false" aria-label="Code editor">${esc(c.src)}</textarea></div>`;

function codeSteps(c) {
  const busy = k => state.busy === 'code-' + k, dis = state.busy ? ' disabled' : '';
  const strip = `<ol class="code-steps" aria-label="Steps">${STEPS.map(([k, l], i) => `<li><button class="code-step${c.step === k ? ' is-on' : ''}" data-cstep="${k}" aria-current="${c.step === k ? 'step' : 'false'}"><span>${i + 1}</span>${l}</button></li>`).join('')}</ol>`;
  const S = STEPS.find(s => s[0] === c.step), next = STEPS[STEPS.indexOf(S) + 1];
  let panel = '';
  if (c.step === 'plan') panel = `<p>Before coding, write the steps you'll take in plain words.</p><textarea class="input" id="cplan" rows="4" placeholder="1. …">${esc(c.myPlan || '')}</textarea>
<button class="btn outline" data-action="codePlan"${dis}>${busy('plan') ? '<span class="spin"></span>' : icon('sparkles', 18)}Help me break it down</button>${c.plan ? `<ol class="sm-list">${c.plan.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>${c.plan.edgeCases.length ? `<p class="fine"><b>Edge cases to test:</b> ${c.plan.edgeCases.map(esc).join(' · ')}</p>` : ''}` : ''}`;
  else if (c.step === 'test') panel = `<p>Write the cases first, one per line: <code>arguments =&gt; expected</code> (JSON). Example: <code>[1, 2, 3] =&gt; 6</code></p><textarea class="input mono" id="ctests" rows="6" spellcheck="false">${esc(c.tests)}</textarea>${(() => { const e = parseTests(c.tests).errors; return e.length ? `<p class="fine bad">${e.map(esc).join('<br>')}</p>` : `<p class="fine">${parseTests(c.tests).tests.length} test cases</p>`; })()}<button class="btn outline" data-action="codeTests"${dis}>${busy('tests') ? '<span class="spin"></span>' : icon('flask', 18)}Suggest test cases</button>`;
  else if (c.step === 'code' || c.step === 'verify') panel = `${c.step === 'code' ? editorHTML(c) : ''}<div class="code-acts"><button class="btn primary" data-action="codeRun"${dis}>${state.busy === 'code-run' ? '<span class="spin"></span>' : icon('play', 18)}Run tests</button>${c.step === 'verify' ? '<button class="btn outline" data-cstep="code">Edit code</button>' : ''}</div>${runRows(c.run)}`;
  else if (c.step === 'review') {
    const r = c.review, rung = c.hint;
    panel = `<p>Smarty reviews your code for bugs, style, complexity and security. Hints come first; the full answer only if you ask.</p><button class="btn primary" data-action="codeReview"${dis}>${busy('review') ? '<span class="spin"></span>' : icon('bug', 18)}Review my code</button>
${r ? `${r.summary ? `<p>${esc(r.summary)}</p>` : ''}${r.complexity ? `<p class="fine"><b>Complexity:</b> ${esc(r.complexity)}</p>` : ''}<ul class="issues">${r.issues.map(x => `<li class="issue ${x.kind}"><span class="chip">${esc(x.kind)}</span>${x.line ? `<b>Line ${x.line}</b> ` : ''}${esc(x.msg)}</li>`).join('') || '<li class="issue ok">No problems found.</li>'}</ul>
<div class="hint-ladder" aria-label="Hint ladder">${HINT_LADDER.map(k => `<span class="rung${HINT_LADDER.indexOf(k) <= HINT_LADDER.indexOf(rung) ? ' is-on' : ''}">${HINT_LABEL[k]}</span>`).join('')}</div>
${rung ? HINT_LADDER.slice(0, HINT_LADDER.indexOf(rung) + 1).map(k => r.hints[k] ? `<div class="hint-box"><b>${HINT_LABEL[k]}</b>${k === 'pseudo' || k === 'solution' ? `<pre class="code-out">${esc(r.hints[k])}</pre>` : `<p>${esc(r.hints[k])}</p>`}</div>` : '').join('') : ''}
${rung !== 'solution' ? `<button class="btn outline" data-action="codeHint">${icon('bulb', 18)}${rung ? 'Next: ' + HINT_LABEL[nextHint(rung)] : 'Give me a nudge'}</button>` : ''}` : ''}`;
  } else panel = `${c.run?.grade ? `<p><b>${c.run.grade.passed}/${c.run.grade.total}</b> tests passed with ${c.hintsUsed} hint${c.hintsUsed === 1 ? '' : 's'}.</p>` : '<p class="muted">Run your tests first so Smarty can record how it went.</p>'}
${c.review?.concepts?.length ? `<p>Concepts to strengthen: ${c.review.concepts.map(x => `<span class="chip">${esc(x)}</span>`).join(' ')}</p>` : ''}
${c.saved ? `<div class="status ok">${icon('check', 20)}<p>Saved to your Smarty profile. Weak concepts will come up in practice.</p></div><button class="btn primary" data-action="codeNext">${icon('next', 18)}Next problem for you</button>` : `<button class="btn primary" data-action="codeRemember"${c.run?.grade ? '' : ' disabled'}>${icon('brain', 18)}Save to my profile</button>`}`;
  return `${strip}<section class="card code-panel" aria-labelledby="cstep-h"><h2 class="h2" id="cstep-h">${S[1]}</h2><p class="fine">${S[2]}</p>${panel}${next && c.step !== 'remember' ? `<button class="btn ghost" data-cstep="${next[0]}">Next: ${next[1]} ${icon('next', 16)}</button>` : ''}</section>`;
}

export function viewCode() {
  const c = codeState(), P = state.learner || emptyProfile(), weak = tutorWeak(P).map(t => t.name);
  const modes = `<div class="code-modes" role="tablist" aria-label="Mode">${MODES.map(([k, l]) => `<button role="tab" class="chip-btn${c.mode === k ? ' is-on' : ''}" data-cmode="${k}" aria-selected="${c.mode === k}">${l}</button>`).join('')}</div>`;
  let body = '';
  if (c.mode === 'solve' || c.mode === 'interview') {
    const list = problemsBy({ topic: c.topic, level: c.level }), sug = suggestProblem(weak, c.done || []);
    body = `<section class="card"><div class="code-filters"><select class="input select" id="ctopic" aria-label="Topic"><option value="">All topics</option>${TOPICS.map(t => `<option${c.topic === t ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select><select class="input select" id="clevel" aria-label="Difficulty"><option value="">Any difficulty</option>${['easy', 'medium', 'hard'].map(l => `<option value="${l}"${c.level === l ? ' selected' : ''}>${l[0].toUpperCase() + l.slice(1)}</option>`).join('')}</select></div>
${c.mode === 'interview' ? `<button class="btn outline" data-action="codeInterview"${state.busy ? ' disabled' : ''}>${state.busy === 'code-interview' ? '<span class="spin"></span>' : icon('sparkles', 18)}New interview problem</button>${c.interviewAt ? `<p class="fine">Started ${new Date(c.interviewAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. Think aloud: write your plan before coding.</p>` : ''}` : `<ul class="prob-list">${list.map(p => `<li><button class="prob${p.id === c.pid ? ' is-on' : ''}" data-cprob="${p.id}"><b>${esc(p.title)}</b><span class="chip">${esc(p.topic)}</span><span class="chip lvl-${p.level}">${p.level}</span>${p.id === sug.id ? '<span class="chip warn">For you</span>' : ''}</button></li>`).join('') || '<li class="muted">No problems match.</li>'}</ul>`}</section>
<section class="card prob-card"><h2 class="h2">${esc(c.problem.title)}</h2><p>${esc(c.problem.text)}</p><p class="fine">Function: <code>${esc(c.lang === 'python' ? snake(c.problem.fn) : c.problem.fn)}(${c.problem.params.map(esc).join(', ')})</code></p></section>${codeSteps(c)}`;
  } else if (c.mode === 'debug') {
    body = `<section class="card"><p>Paste the code that misbehaves and say what goes wrong. Smarty gives hints before the fix.</p><input class="input" id="cbug" placeholder="What goes wrong? e.g. returns 0 for [2, 4]" value="${esc(c.bug || '')}">${editorHTML(c)}</section>${codeSteps({ ...c, step: ['code', 'test', 'verify', 'review', 'remember'].includes(c.step) ? c.step : 'review' })}`;
  } else if (c.mode === 'explain') {
    const x = c.explain;
    body = `<section class="card">${editorHTML(c)}<button class="btn primary" data-action="codeExplain"${state.busy ? ' disabled' : ''}>${state.busy === 'code-explain' ? '<span class="spin"></span>' : icon('bulb', 18)}Explain this code</button></section>${x ? `<section class="card"><h2 class="h2">What it does</h2><p>${esc(x.overview)}</p><ol class="explain-lines">${x.lines.map(l => `<li>${l.line ? `<b>Line ${l.line}</b> ` : ''}${esc(l.text)}</li>`).join('')}</ol>${x.complexity ? `<p class="fine"><b>Complexity:</b> ${esc(x.complexity)}</p>` : ''}${x.tryThis ? `<p class="fine"><b>Try this:</b> ${esc(x.tryThis)}</p>` : ''}</section>` : ''}`;
  } else {
    const l = c.lesson;
    body = `<section class="card"><label class="field"><span>Concept</span><select class="input select" id="cconcept">${CONCEPTS.map(k => `<option${(c.concept || weak.find(w => CONCEPTS.includes(w)) || 'Recursion') === k ? ' selected' : ''}>${esc(k)}</option>`).join('')}</select></label><button class="btn primary" data-action="codeLesson"${state.busy ? ' disabled' : ''}>${state.busy === 'code-lesson' ? '<span class="spin"></span>' : icon('study', 18)}Teach me</button></section>
${l ? `<section class="card lesson">${fmtAnswer(l.lesson, null)}${l.exercise ? `<button class="btn primary" data-action="codeExercise">${icon('code', 18)}Try the exercise: ${esc(l.exercise.title || 'practice')}</button>` : ''}</section>` : ''}`;
  }
  const ai = aiAvailable() ? '' : `<div class="status warn">${icon('info', 20)}<p>Running JavaScript and Python works offline. Plans, reviews, hints and lessons need the AI helper. <button class="link-btn" data-view="settings">Set it up</button></p></div>`;
  return `${backHead('Smarty Code')}<div class="view narrow smarty-code"><p class="muted page-sub">Learn to code step by step: plan, test first, implement, review, verify, remember.</p>${modes}${ai}${body}</div>`;
}

export async function mountCodeEditor() {
  const host = app.querySelector('#cm-host');
  if (!host || !state.code) return;
  try {
    const dark = document.documentElement.matches('[data-theme="dark"],[data-theme="glass"],[data-theme="anime"],[data-theme="royal"]');
    await mountEditor(host, { code: state.code.src, lang: state.code.lang, dark, onChange: v => { state.code.src = v; saveCode(); } });
    host.querySelector('.cm-fallback')?.remove();
    host.classList.add('is-cm');
  } catch { /* plain textarea stays as fallback */ }
}

ui.mountCodeEditor = mountCodeEditor;
