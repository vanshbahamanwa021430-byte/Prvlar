import { outline, contextInfo, pdfText } from '../../study/documents.js';
import { matchFigure } from '../../study/figures.js';
import { ocrImage } from '../../study/ocr.js';
import { getUrl } from '../../cloud/net.js';
import { buildPlan, scoreQuestion, answerText, correctText, profileFromAnalysis, mostRepeated, estimateDifficulty, examDocWarning } from '../../exams/examprofile.js';
import { blankPattern, BLANK_SECTION, patternTotals, patternErrors, profileFromPattern } from '../../exams/patternbuilder.js';
import { PRESETS, normalizeTiming, autoMinutes, canPause, describeTiming, dueWarning, activeMs, tickQuestion, questionExpired, fmtDuration } from '../../exams/timing.js';
import { gradeMCQ, makeAttempt, EXAM_MINUTES, QUESTION_COUNT } from '../../exams/engine.js';
import { topicPerformance, resultSummary } from '../../study/insights.js';
import { analysePapers, gradeWritten } from '../../ai/ai.js';
import { traceFromAttempt } from '../../ai/tutor.js';
import { db, saveAttempt, getAttempts, saveProfile, getProfiles } from '../../core/storage.js';
import { pctOf } from '../../study/progress.js';
import { chime } from '../../study/sound.js';
import { isAdult } from '../../cloud/age.js';
import { uuid } from '../../core/platform.js';
import { icon } from '../../core/icons.js';
import {
  state, runtime, ui, ED, EXAM_GROUPS, AI_NOTE, esc, current, docTitle,
  attemptTitle, docAttempts, examLive, examMinutes, timeLeft, isPaused,
  fmtTime, fmtDateTime, plural, pct, answered, backHead, seg, docPicker,
  readJSON, writeJSON, saveDraft, draftKey, aiAvailable, aiName, aiConfig,
  requireAi, aiAllowedQuiet, usingServer, render, go, toast,
  fail, mistakeCards
} from '../context.js';
import { pageOf } from './study.js';
import { recordTrace } from './smarty.js';

export const SIZES = [10, 15, 20, 30];
export const TYPE_LABEL = { mcq: 'Single correct', multi: 'One or more correct', numerical: 'Numerical answer', written: 'Written answer' };
export const METHOD = { 'answer key': 'Answer key', 'AI provisional': 'AI, first opinion', 'manual review': 'You', 'self assessment pending': 'Needs your mark' };
export const neg = n => n ? `−${+n.toFixed(2)}` : 'no negative';
export const pick = () => ({ id: 'standard', level: 0, size: 20, ...(readJSON('prvlar-exam-pick', {}) || {}) });
export const pickedProfile = () => { const id = pick().id; return id === 'standard' ? null : [...runtime.BUILTIN, ...(state.profiles || [])].find(p => p.id === id) || null; };
export const wordCount = t => { const n = String(t || '').trim().split(/\s+/).filter(Boolean).length; return plural(n, 'word'); };
export const myUni = () => readJSON('prvlar-uni-me', {}) || {};
export const looksScanned = text => String(text || '').replace(/\s+/g, '').length < 300;
export const paperFromText = (title, text, pages = 0) => ({ title, text, pages, scanned: looksScanned(text) });
export const labFigures = () => state.lab.papers.flatMap(x => x.figures || []).slice(0, 24).map((f, i) => ({ ...f, id: 'F' + (i + 1) }));
export const labPapersForAI = () => {
  const list = state.lab.papers.filter(x => x.text && !x.scanned).map(x => ({ title: x.title, text: x.text }));
  if (state.lab.pasted.trim().length > 200) list.unshift({ title: 'Pasted text', text: state.lab.pasted });
  return list;
};

export function mergeRepeated(local = [], ai = []) {
  const out = [...local];
  for (const r of ai) if (!out.some(x => x.question.toLowerCase().slice(0, 40) === r.question.toLowerCase().slice(0, 40))) out.push(r);
  return out.sort((a, b) => b.times - a.times).slice(0, 15);
}

export async function saveProfileAndUse(p) {
  await saveProfile(p);
  state.profiles = await getProfiles();
  writeJSON('prvlar-exam-pick', { ...pick(), id: p.id, level: 0 });
}

export async function addPaperFiles(files) {
  for (const f of files) {
    const entry = { title: f.name, status: 'Reading…' };
    state.lab.papers.push(entry);
    render();
    try {
      const { text, pages, figures: figs = [] } = /\.(png|jpe?g|webp)$/i.test(f.name)
        ? { text: await ocrImage(f, f.name), pages: 1 }
        : await pdfText(new Uint8Array(await f.arrayBuffer()), { name: f.name, figures: true });
      Object.assign(entry, paperFromText(f.name, text, pages), { status: '', figures: figs });
    } catch (e) {
      Object.assign(entry, { status: '', error: /cancel/i.test(e.message) ? 'Scanning stopped.' : 'Could not read this file.' });
    }
    render();
  }
}

export function papersHTML(list) {
  return list.length ? `<ul class="paper-list">${list.map((x, i) => `<li><span class="paper-ic${x.error ? ' bad' : x.scanned ? ' warn' : x.text ? ' ok' : ''}">${icon(x.error ? 'xCircle' : x.scanned ? 'alert' : x.text ? 'checkCircle' : 'file', 17)}</span><span class="paper-t"><b>${esc(x.title)}</b><span class="fine">${x.status ? esc(x.status) : x.error ? esc(x.error) : x.scanned ? 'Scanned (no text layer) – skipped' : x.text ? `${x.pages ? plural(x.pages, 'page') + ' · ' : ''}${x.text.length.toLocaleString()} characters` : 'Waiting'}</span></span><button class="icon-btn" data-delpaper="${i}" aria-label="Remove">${icon('x', 16)}</button></li>`).join('')}</ul>` : '';
}

export function profileSummaryHTML(p, level) {
  const plan = buildPlan(p, level, pick().size), mix = plan.mix, pt = p.pattern;
  return `<div class="exam-sum">
<div class="spec"><div><b>${plan.slots.length}</b><span>Questions</span></div><div><b>${plan.totalMarks}</b><span>Marks</span></div><div><b>${plan.minutes}:00</b><span>Minutes</span></div><div><b>${mix.easy}/${mix.medium}/${mix.hard}</b><span>Easy/Med/Hard %</span></div></div>
<p class="fine">${esc(p.fullName || p.name)}${pt.durationMin ? ` · real paper: ${pt.totalQuestions} questions, ${pt.totalMarks || '?'} marks, ${pt.durationMin} min` : ''}. Practice keeps the exam's question types, marks, negative marking and time per question.</p>
<ul class="exam-secs">${pt.sections.map((s, i) => `<li><b>${esc(s.name)}</b><span>${esc(TYPE_LABEL[s.type])} · ${s.count} × ${s.marks} marks · ${neg(s.negative)}${pt.sectionalMin ? ` · ${pt.sectionalMin[i]} min` : ''}${s.type === 'multi' && s.partial === 'jee-advanced' ? ' · partial marks' : ''}</span></li>`).join('')}</ul>
<p class="fine">${p.difficulty ? `Difficulty from past papers: ${esc(p.difficulty.basis || '')}` : 'No reliable difficulty data for this exam, so a standard 30/50/20 mix is used.'}</p>
<p class="fine exam-disclaimer">Practice in the style of this exam only. Not affiliated with or endorsed by the exam’s conducting body (such as NTA). No official papers are included.</p>
${p.assumptions?.length ? `<div class="status warn">${icon('alert', 18)}<p><b>Assumed, not official:</b> ${p.assumptions.map(esc).join(' ')}</p></div>` : ''}
<details class="exam-src"><summary>Where this comes from</summary><p class="fine">${esc(p.coverage?.note || '')}</p>
${p.topics?.length ? `<p class="fine"><b>Most asked:</b> ${p.topics.slice(0, 8).map(t => esc(t.name) + (t.weight != null ? ` (${t.weight})` : '')).join(', ')}${p.topicsBasis ? ` — ${esc(p.topicsBasis)}` : ''}</p>` : ''}
${p.meta?.repeated?.length ? `<p class="fine"><b>Most repeated questions:</b></p><ol class="fine rep-list">${p.meta.repeated.slice(0, 5).map(r => `<li>${esc(r.question)} <span class="chip">×${r.times}</span></li>`).join('')}</ol>` : ''}
<ul class="fine src-list">${p.sources.map(s => `<li>${esc(s.kind === 'official' ? 'Official' : s.kind === 'user' ? 'Your paper' : 'Analysis')}: ${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title || s.url)}</a>` : esc(s.title)}${s.years ? ` (${esc(s.years)})` : ''}</li>`).join('')}</ul></details></div>`;
}

export function examPickerHTML() {
  const pk = pick(), p = pickedProfile(), mine = state.profiles || [];
  const opt = x => `<option value="${esc(x.id)}"${pk.id === x.id ? ' selected' : ''}>${esc(x.name)}</option>`;
  return `<section class="card exam-pick" aria-labelledby="ep-h"><h2 class="h2 with-icon" id="ep-h">${icon('trophy', 19)}Exam style</h2>
<label class="field"><span>Make the test like</span><select class="input select" id="exam-pick"><option value="standard"${pk.id === 'standard' ? ' selected' : ''}>Standard practice (10 MCQ + 10 written)</option>
${EXAM_GROUPS.map(g => { const l = runtime.BUILTIN.filter(x => x.kind === 'builtin' && (x.group || 'Engineering') === g); return l.length ? `<optgroup label="${g}">${l.map(opt).join('')}</optgroup>` : ''; }).join('')}
${ED.group(mine, opt)}${mine.some(x => x.kind === 'papers') ? `<optgroup label="Your university">${mine.filter(x => x.kind === 'papers').map(opt).join('')}</optgroup>` : ''}
${mine.some(x => x.kind === 'custom') ? `<optgroup label="Your exams">${mine.filter(x => x.kind === 'custom').map(opt).join('')}</optgroup>` : ''}</select></label>
${p ? `<div class="level-row"><span class="fine">Level</span><div class="seg" role="tablist">${[[-1, 'Easier'], [0, 'Exam normal'], [1, 'Harder']].map(([v, l]) => `<button role="tab" class="seg-btn${pk.level === v ? ' is-on' : ''}" data-level="${v}" aria-selected="${pk.level === v}">${l}</button>`).join('')}</div>
<label class="size-pick"><span class="fine">Questions</span><select class="input select" id="exam-size">${SIZES.map(n => `<option${pk.size === n ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div>
${profileSummaryHTML(p, pk.level)}${(() => { const doc = current(); const w = doc && examDocWarning(p, outline(doc).map(n => n.title + ' ' + (n.text || '')).join(' ')); return w ? `<div class="status warn exam-mismatch" role="status">${icon('alert', 18)}<p>${esc(w)}</p></div>` : ''; })()}` : ''}
<p class="fine">All exams are “-style”: practice questions are AI-written in the exam’s pattern (plus anything you import). No official papers or logos.</p>
<div class="row"><button class="btn outline sm" data-lab="pattern">${icon('plus', 17)}Custom exam (your pattern)</button><button class="btn outline sm" data-lab="custom">${icon('file', 17)}Custom exam from past papers</button>${ED.labBtn()}<button class="btn outline sm" data-lab="papers">${icon('grad', 17)}Past papers (End Sem)</button></div></section>`;
}

export function pbSummary(b) {
  const tot = patternTotals(b), errs = patternErrors(b);
  return `<div class="spec"><div><b>${tot.questions}</b><span>Questions</span></div><div><b>${tot.marks}</b><span>Marks</span></div><div><b>${esc(b.durationMin)}</b><span>Minutes</span></div></div>
${errs.length ? `<div class="status warn" role="status">${icon('alert', 18)}<p>${errs.map(esc).join(' ')}</p></div>` : ''}
<button class="btn primary big block" data-action="pbSave"${errs.length ? ' disabled' : ''}>${icon('checkCircle', 19)}Save and use this exam</button>`;
}

export function patternBuilderHTML() {
  const b = state.pb || (state.pb = blankPattern());
  const sec = (s, i) => `<fieldset class="pb-sec card" data-pbsec="${i}"><legend>Section ${i + 1}</legend>
<label class="field"><span>Name</span><input class="input" data-pbf="name" value="${esc(s.name)}" placeholder="e.g. Physics MCQ"></label>
<div class="field-row"><label class="field"><span>Type</span><select class="input select" data-pbf="type">${Object.entries(TYPE_LABEL).map(([k, l]) => `<option value="${k}"${s.type === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
<label class="field"><span>Questions</span><input class="input" type="number" min="1" max="500" data-pbf="count" value="${s.count}"></label></div>
<div class="field-row"><label class="field"><span>Marks each</span><input class="input" type="number" step="0.25" min="0.25" data-pbf="marks" value="${s.marks}"></label>
<label class="field"><span>Negative (wrong)</span><input class="input" type="number" step="0.01" min="0" data-pbf="negative" value="${s.negative}"></label></div>
${b.sections.length > 1 ? `<button class="btn ghost sm" data-action="pbDel" data-i="${i}">${icon('trash', 16)}Remove section</button>` : ''}</fieldset>`;
  return `<section class="card" aria-labelledby="pb-h"><h2 class="h2" id="pb-h">Custom exam — your own pattern</h2><p class="muted">Set sections, question types, marks, negative marking and duration. Smarty writes practice tests in this pattern from your documents.</p>
<label class="field"><span>Exam name</span><input class="input" id="pb-name" value="${esc(b.name)}" placeholder="e.g. College physics mid-term"></label>
<label class="field"><span>Duration (minutes)</span><input class="input" type="number" min="1" max="600" id="pb-dur" value="${b.durationMin}"></label>
${b.sections.map(sec).join('')}<button class="btn outline sm" data-action="pbAdd">${icon('plus', 16)}Add section</button>
<label class="field"><span>Syllabus topics (optional, comma separated)</span><textarea class="input" id="pb-topics" rows="2" placeholder="e.g. Kinematics, Optics, Thermodynamics">${esc(b.topics)}</textarea></label>
<div id="pb-sum" aria-live="polite">${pbSummary(b)}</div></section>`;
}

export function viewPastPapers() {
  const me = myUni(), lab = state.lab;
  const working = state.busy === 'analyse' ? `<div class="working" role="status"><span class="spin"></span><div><b>${esc(state.labStatus || 'Working…')}</b></div></div>` : '';
  return `<section class="card" aria-labelledby="uni-h"><h2 class="h2 with-icon" id="uni-h">${icon('grad', 19)}My university</h2><p class="muted">Optional. Helps the AI understand your papers. Nothing is downloaded from any university site.</p>
<label class="field"><span>University or college</span><input class="input" id="uni-name" value="${esc(me.name || '')}" placeholder="Type your university" autocomplete="off"></label>
<div class="row"><label class="field"><span>Program</span><input class="input" id="uni-prog" value="${esc(me.program || '')}" placeholder="e.g. B.Tech CSE" autocomplete="off"></label><label class="field"><span>Semester</span><input class="input" id="uni-sem" inputmode="numeric" value="${esc(me.semester || '')}" placeholder="e.g. 3" autocomplete="off"></label></div></section>
<section class="card"><h2 class="h2">End Sem past papers</h2><p class="muted">Add papers of one subject: PDFs, scanned PDFs or photos (read on this device with OCR), or a link you have access to. The AI reads them and builds an exam profile with the most repeated questions.</p>
<label class="field"><span>Subject</span><input class="input" id="pp-subject" value="${esc(lab.ppSubject || '')}" placeholder="e.g. Engineering Physics" autocomplete="off"></label>
<label class="btn outline file-btn">${icon('upload', 18)}<span>Add PDFs or photos</span><input type="file" data-paperpdf accept=".pdf,application/pdf,.jpg,.jpeg,.png,.webp,image/*" multiple></label>
<div class="composer"><input class="input" id="pp-url" type="url" placeholder="Or paste a link to a PDF" value="${esc(state.ppUrl || '')}" autocomplete="off"><button class="btn outline sm" data-action="ppAddUrl"${state.busy ? ' disabled' : ''}>${icon('download', 17)}Add</button></div>
${papersHTML(lab.papers)}${working}
${lab.papers.some(x => x.text && !x.scanned) ? `<button class="btn primary big block" data-action="ppAnalyse"${state.busy || !aiAvailable() ? ' disabled' : ''}>${icon('sparkles', 19)}Analyse and save End Sem profile</button>` : ''}
${aiAvailable() ? '' : `<p class="fine">Add an AI key or server in Settings first.</p>`}
${lab.repeated?.length ? `<h3 class="h3">Most repeated questions</h3><ol class="rep-list">${lab.repeated.map(r => `<li>${esc(r.question)} <span class="chip">×${r.times}</span></li>`).join('')}</ol>` : ''}
<p class="fine">Only add papers you are allowed to use.</p></section>`;
}

export function viewExamLab() {
  const tab = state.labTab || 'custom', lab = state.lab, mine = state.profiles || [];
  const working = state.busy === 'analyse' ? `<div class="working" role="status"><span class="spin"></span><div><b>${esc(state.labStatus || 'Working…')}</b></div></div>` : '';
  const yours = mine.length ? `<h2 class="section-h">Your exam profiles</h2><ul class="list card">${mine.map(p => `<li class="list-row prof-row"><span class="feature-icon ${p.kind !== 'custom' ? 'f-green' : 'f-violet'}">${icon(p.kind !== 'custom' ? 'grad' : 'trophy', 20)}</span><span class="lr-text"><b>${esc(p.name)}</b><span>${plural(p.pattern.totalQuestions, 'question')} · ${esc(p.coverage?.note?.match(/\d+ papers?/)?.[0] || '')}${p.meta?.repeated?.length ? ` · ${p.meta.repeated.length} repeated` : ''}</span></span><button class="btn outline sm" data-useprof="${esc(p.id)}">Use</button><button class="icon-btn" data-delprof="${esc(p.id)}" aria-label="Delete ${esc(p.name)}">${icon('trash', 18)}</button></li>`).join('')}</ul>` : '';
  const custom = `<section class="card"><h2 class="h2">Custom exam</h2><p class="muted">Paste past papers or add their PDFs. The AI reads them and writes an exam profile: pattern, marks, negative marking, difficulty, topics and repeated questions. Tests then follow that profile.</p>
<label class="field"><span>Exam name</span><input class="input" id="cx-name" value="${esc(lab.name)}" placeholder="e.g. Thermodynamics mid-term" autocomplete="off"></label>
<label class="field"><span>Paste question papers (optional)</span><textarea class="input" id="cx-text" rows="6" placeholder="Paste one or more papers here…">${esc(lab.pasted)}</textarea></label>
<label class="btn outline file-btn">${icon('upload', 18)}<span>Add PDFs</span><input type="file" data-paperpdf accept=".pdf,application/pdf" multiple></label>
${papersHTML(lab.papers)}${working}
<button class="btn primary big block" data-action="analyseCustom"${state.busy || !aiAvailable() ? ' disabled' : ''}>${icon('sparkles', 19)}Analyse and save profile</button>
${aiAvailable() ? '' : `<p class="fine">Add an AI key or server in Settings first.</p>`}</section>`;
  return `${backHead('Exam profiles')}<div class="view narrow exam-lab">${seg('lab', tab, [['custom', 'Custom exam', 'trophy'], ...ED.labTabs, ['papers', 'Past papers', 'grad']])}
${ED.labTabs.some(x => x[0] === tab) ? ED.labView(tab, { lab, working }) : tab === 'papers' ? viewPastPapers() : tab === 'pattern' ? patternBuilderHTML() : custom}${yours}</div>`;
}

export const papersActions = {
  async ppAddUrl() {
    const url = (document.getElementById('pp-url')?.value || '').trim();
    if (!/^https?:\/\/\S+$/i.test(url)) throw Error('Paste a full link starting with https://');
    const entry = { title: decodeURIComponent(url.split('/').pop().split('?')[0] || 'Paper').slice(0, 80), status: 'Downloading…', url };
    state.lab.papers.push(entry); state.ppUrl = ''; render();
    try { const { text, pages, figures = [] } = await pdfText(await getUrl(url, 'bytes', 90000), { name: entry.title, figures: true }); Object.assign(entry, paperFromText(entry.title, text, pages), { status: '', figures }); }
    catch (e) { Object.assign(entry, { status: '', error: /cancel/i.test(e.message) ? 'Scanning stopped.' : 'Could not download or read this link.' }); }
    render();
  },
  async ppAnalyse() {
    const papers = labPapersForAI(); if (!papers.length) return;
    const me = myUni(), subject = (state.lab.ppSubject || '').trim() || 'My subject', ai = requireAi('analyse the End Sem papers');
    if (!confirm(`Send the text of ${plural(papers.length, 'paper')} to ${aiName()} for analysis?`)) return;
    state.busy = 'analyse'; state.labStatus = 'Analysing End Sem papers…'; render();
    try {
      const ctx = [me.name, me.program, me.semester ? 'semester ' + me.semester : ''].filter(Boolean).join(', ');
      const obj = await analysePapers(papers, ai, `These are End Semester examination papers of one subject (${subject})${ctx ? ' from ' + ctx : ''}. Detect sections and marks from the papers.`);
      const p = profileFromAnalysis(obj, { id: 'papers-' + uuid().slice(0, 8), name: `End Sem · ${subject}`, kind: 'papers', papers: papers.length, sourceTitles: papers.map(x => x.title), measured: estimateDifficulty(papers.map(x => x.text)) });
      p.sources = state.lab.papers.filter(x => x.text && !x.scanned).map(x => ({ kind: 'user', title: x.title, url: x.url || null }));
      p.meta.repeated = mergeRepeated(mostRepeated(papers.map(x => x.text)), p.meta.repeated);
      { const f = labFigures(); if (f.length) p.meta.figures = f; }
      await saveProfileAndUse(p); state.lab.repeated = p.meta.repeated;
      state.notice = `“${p.name}” saved and chosen for your next practice test.`;
    } finally { state.busy = ''; }
    render();
  }
};

export const examActions = {
  async analyseCustom() {
    const papers = labPapersForAI(); if (!papers.length) throw Error('Paste a question paper or add a PDF with text first.');
    const name = state.lab.name.trim() || 'My exam', ai = requireAi('analyse your papers');
    if (!confirm(`Send the text of ${plural(papers.length, 'paper')} to ${aiName()} for analysis?`)) return;
    state.busy = 'analyse'; state.labStatus = 'Smarty is analysing your papers…'; render();
    try {
      const obj = await analysePapers(papers, ai);
      const local = mostRepeated(papers.map(p => p.text));
      const p = profileFromAnalysis(obj, { id: 'custom-' + uuid().slice(0, 8), name, papers: papers.length, sourceTitles: papers.map(x => x.title), measured: estimateDifficulty(papers.map(x => x.text)) });
      p.meta.repeated = mergeRepeated(local, p.meta.repeated);
      { const f = labFigures(); if (f.length) p.meta.figures = f; }
      await saveProfileAndUse(p);
      state.lab = { name: '', pasted: '', papers: [], repeated: p.meta.repeated };
      state.notice = `“${p.name}” saved. Practice tests now follow it.`;
    } finally { state.busy = ''; }
    render();
  }
};

export function attachFigures(questions, figures, doc) {
  return questions.map(q => {
    const f = matchFigure({ prompt: q.prompt, figure: q.figureRef }, figures);
    if (f) return { ...q, figure: { img: f.img, caption: `Figure from past paper${f.q ? `, question ${f.q}` : ''} (page ${f.page})` } };
    const n = pageOf(q.source);
    return n && doc?.figPages?.includes(n) ? { ...q, figurePage: { docId: doc.id, page: n } } : q;
  });
}

export const figureHTML = q => q.figure ? `<figure class="q-fig"><button class="zoomable" data-zoom="${esc(q.figure.img)}" aria-label="Zoom figure"><img src="${esc(q.figure.img)}" alt="${esc(q.figure.caption)}"></button><figcaption>${esc(q.figure.caption)} · tap to zoom</figcaption></figure>`
  : q.figurePage ? `<button class="btn outline sm q-figbtn" data-figpage="${esc(q.figurePage.docId)}:${q.figurePage.page}">${icon('file', 16)}Show figure (page ${q.figurePage.page})</button>` : '';

export function ringSVG(p, size = 168, stroke = 14, extra = '') {
  p = pctOf({ percent: p });
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, band = p >= 70 ? 'good' : p >= 40 ? 'mid' : 'low';
  return `<svg class="ring ${band} ${extra}" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${p} percent"><circle class="track" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}"/><circle class="val" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${(c * (1 - p / 100)).toFixed(2)}"/><text x="50%" y="50%" text-anchor="middle" dominant-baseline="central">${p}%</text></svg>`;
}

export function attemptRow(a) {
  return `<li><button class="attempt" data-attempt="${esc(a.id)}">${ringSVG(a.percent, 52, 6, 'small')}<span class="attempt-main"><span class="attempt-doc">${esc(attemptTitle(a))}</span><span class="attempt-date">${esc(fmtDateTime(a.submittedAt))}${a.provisional ? ' <span class="chip warn">Check marks</span>' : ''}</span></span><span class="attempt-marks">${a.earned}/${a.total}</span>${icon('chevR', 20)}</button></li>`;
}

function setupTimingInfo() {
  const prof = pickedProfile();
  if (prof) { try { const pk = pick(); return { paperMinutes: buildPlan(prof, pk.level, pk.size).minutes || 0 }; } catch { /* fall through */ } }
  return { paperMinutes: EXAM_MINUTES };
}

function timingCardHTML() {
  const t = state.timing, auto = autoMinutes({ paperMinutes: setupTimingInfo().paperMinutes });
  const opt = (mode, minutes, label) => { const on = t.mode === mode && (mode !== 'preset' || t.minutes === minutes); return `<button class="seg-btn${on ? ' is-on' : ''}" data-tmode="${mode}" data-tmin="${minutes}" aria-pressed="${on}">${label}</button>`; };
  return `<section class="card timing-card" aria-labelledby="tm-h"><h2 class="h2" id="tm-h">${icon('clock', 20)}Time limit</h2>
<div class="seg wrap" role="group" aria-label="Time limit">${opt('auto', 0, `Auto · ${auto} min`)}${opt('none', 0, 'No limit')}${PRESETS.filter(Boolean).map(m => opt('preset', m, m >= 60 ? `${m / 60} h` : `${m} min`)).join('')}${opt('custom', t.minutes, 'Custom')}</div>
${t.mode === 'custom' ? `<div class="field-row"><label class="field"><span>Hours</span><input class="input" type="number" min="0" max="10" id="tm-h-in" value="${Math.floor(t.minutes / 60)}"></label><label class="field"><span>Minutes</span><input class="input" type="number" min="0" max="59" id="tm-m-in" value="${t.minutes % 60}"></label></div>` : ''}
<p class="fine">${t.mode === 'auto' ? 'Auto uses the real paper’s duration, scaled to the number of questions and marks.' : t.mode === 'none' ? 'Untimed: the clock counts up and you can pause.' : 'Warnings at 10, 5 and 1 minute left. When time ends, the test is submitted.'}</p>
<label class="field"><span>Time per question (optional)</span><select class="input select" id="tm-perq">${[[0, 'Off'], [30, '30 s'], [60, '1 min'], [90, '1.5 min'], [120, '2 min'], [180, '3 min'], [300, '5 min']].map(([v, l]) => `<option value="${v}"${t.perQ === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
<label class="toggle-row compact"><span><b>Practice mode</b><span>Lets you pause a timed test.</span></span><input type="checkbox" class="switch" id="tm-practice"${t.practice ? ' checked' : ''}></label></section>`;
}

export function viewTestSetup(doc) {
  const info = contextInfo(doc), ready = aiAvailable();
  const warn = [info.total < 2000 ? 'This document looks short for 20 different questions. If no test can be made, import more material.' : '', info.truncated ? 'This is a long document, so a sample of text from every section is sent.' : ''].filter(Boolean);
  const mine = docAttempts(doc.id);
  return `${backHead('Practice Test', '', true)}<div class="view narrow">
<section class="test-intro"><span class="ask-icon big">${icon('test', 30)}</span><h2>Test yourself on</h2>${state.docs.length > 1 ? docPicker() : `<p class="test-doc">${esc(docTitle(doc))}</p>`}</section>
${examPickerHTML()}
<section class="card test-spec">${pickedProfile() ? '' : `<div class="spec"><div><b>${QUESTION_COUNT}</b><span>Questions</span></div><div><b>10</b><span>Multiple choice</span></div><div><b>10</b><span>Written</span></div><div><b>${esc(describeTiming(state.timing, setupTimingInfo()))}</b><span>Time</span></div></div>`}
<p class="muted">${pickedProfile() ? 'Objective answers are marked by the answer key with the exam’s negative and partial marking.' : 'Multiple-choice answers are marked by the answer key.'} Written answers get a first mark from the AI, and you can change any mark afterwards.</p>
${timingCardHTML()}
${ready ? `<div class="status ok">${icon('checkCircle', 20)}<p>Questions will be written by ${esc(aiName())}. Your document’s text is sent only after you confirm.</p></div>`
    : `<div class="status warn">${icon('info', 20)}<div><p>Add an AI key, or choose your own AI server, to write the questions.</p><button class="btn outline sm" data-view="settings">${icon('settings', 17)}Open AI settings</button></div></div>`}
${warn.map(w => `<div class="status warn">${icon('alert', 20)}<p>${w}</p></div>`).join('')}
${state.busy === 'generate' ? '<div class="working" role="status"><span class="spin"></span><div><b>Smarty is making your test…</b><p class="fine">This usually takes under a minute. An offline AI on a PC can take several minutes.</p></div></div>'
    : `<button class="btn primary big block" data-action="generate"${ready ? '' : ' disabled'}>${icon('sparkles', 20)}Generate test</button>`}
<p class="fine center">If your document can’t support the questions, no test is made rather than inventing content. Questions always come from your document; the exam only sets their style.</p></section>
${mine.length ? `<h2 class="section-h">Your tests on this document</h2><ul class="attempts">${mine.slice(0, 5).map(attemptRow).join('')}</ul>` : ''}
</div>`;
}

function timerRing() {
  const left = Math.max(0, timeLeft()), frac = examMinutes() ? Math.max(0, Math.min(1, left / (examMinutes() * 60000))) : 1;
  const r = 54, c = 2 * Math.PI * r;
  return `<div class="timer-ring" role="timer" aria-label="Time left"><svg viewBox="0 0 128 128" width="128" height="128" aria-hidden="true"><defs><linearGradient id="tg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5B8CFF"/><stop offset="1" stop-color="#9C8CFF"/></linearGradient></defs>
<circle class="tr-track" cx="64" cy="64" r="${r}"/><circle class="tr-val" id="timer-arc" stroke="url(#tg)" cx="64" cy="64" r="${r}" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${(c * (1 - frac)).toFixed(2)}"/></svg>
<div class="tr-text"><b id="timer-text">${fmtTime(examMinutes() ? left : timeLeft())}</b><span>${isPaused() ? 'Paused' : examMinutes() ? 'Time left' : 'Elapsed'}</span></div></div>`;
}

export function viewExam() {
  const qs = state.questions, i = Math.min(state.qIndex, qs.length - 1), q = qs[i];
  const done = qs.filter(answered).length, flagged = state.flags.has(q.id), last = i === qs.length - 1;
  const a = state.answers[q.id];
  const body = q.type === 'mcq'
    ? `<div class="options" role="radiogroup" aria-label="Answer options">${q.options.map((o, j) => { const on = String(a) === String(j); return `<label class="option${on ? ' is-on' : ''}"><input type="radio" name="${esc(q.id)}" data-answer="${esc(q.id)}" value="${j}"${on ? ' checked' : ''}><span class="opt-letter" aria-hidden="true">${'ABCD'[j]}</span><span class="opt-text">${esc(o)}</span></label>`; }).join('')}</div>`
    : q.type === 'multi'
      ? `<p class="fine">Choose all correct options.</p><div class="options" role="group" aria-label="Answer options">${q.options.map((o, j) => { const on = Array.isArray(a) && a.includes(j); return `<label class="option multi${on ? ' is-on' : ''}"><input type="checkbox" data-multi="${esc(q.id)}" value="${j}"${on ? ' checked' : ''}><span class="opt-letter" aria-hidden="true">${'ABCD'[j]}</span><span class="opt-text">${esc(o)}</span></label>`; }).join('')}</div>`
      : q.type === 'numerical'
        ? `<label class="field num-answer"><span>Your answer${q.answerFormat === 'integer' ? ' (a whole number)' : ''}</span><input class="input" type="text" inputmode="decimal" autocomplete="off" data-answer="${esc(q.id)}" value="${esc(a ?? '')}" placeholder="${q.answerFormat === 'integer' ? 'e.g. 12' : 'e.g. 3.14'}"></label>`
        : `<textarea class="input written" rows="7" data-answer="${esc(q.id)}" aria-label="Your answer to question ${i + 1}" placeholder="Write your answer…">${esc(a || '')}</textarea><span class="fine wc" data-wc="${esc(q.id)}">${wordCount(a)}</span>`;
  const meta = `<span class="chip">${TYPE_LABEL[q.type] || 'Question'}</span><span class="chip">${plural(q.marks, 'mark')}</span>${q.negative ? `<span class="chip warn">${neg(q.negative)} if wrong</span>` : ''}${q.type === 'multi' && q.partial === 'jee-advanced' ? '<span class="chip">Partial marks</span>' : ''}${q.difficulty ? `<span class="chip diff-${q.difficulty}">${q.difficulty}</span>` : ''}`;
  return `${backHead('Practice Test', `<button class="icon-btn" data-action="openGrid" aria-label="All questions" title="All questions">${icon('more', 21)}</button>`, true)}<div class="view narrow exam">
<div class="exam-top">${timerRing()}${canPause(state.examMeta?.timing) ? `<button class="btn outline sm" data-action="testPause">${icon(isPaused() ? 'play' : 'pause', 16)}${isPaused() ? 'Resume' : 'Pause'}</button>` : ''}<button class="qcount" data-action="openGrid" aria-label="Question ${i + 1} of ${qs.length}. Show all questions"><b>Q ${i + 1}</b>/${qs.length}</button></div>
<div class="qbar" aria-hidden="true"><span id="qbar-fill" style="width:${pct(done, qs.length)}%"></span></div>
<p class="fine center" id="answered-count">${done} of ${qs.length} answered</p>
${state.examMeta?.profileId ? `<p class="exam-badge">${icon('trophy', 15)}${esc(state.examMeta.profileName)} · ${esc(state.examMeta.levelName || '')}${q.section ? ` · ${esc(q.section)}` : ''}</p>` : ''}<article class="question" id="question"><div class="q-meta">${meta}</div>
<h2 class="q-text">${esc(q.prompt)}</h2>${figureHTML(q)}${body}</article>
<div class="exam-actions"><button class="icon-btn square" data-action="prevQ" aria-label="Previous question"${i === 0 ? ' disabled' : ''}>${icon('chevL', 22)}</button>
<button class="icon-btn square flag${flagged ? ' is-on' : ''}" data-flag="${esc(q.id)}" aria-pressed="${flagged}" aria-label="Flag for review">${icon('bookmark', 21)}</button>
<button class="btn primary big grow" data-action="${last ? 'openGrid' : 'nextQ'}"${state.busy ? ' disabled' : ''}>${state.busy === 'submit' ? '<span class="spin"></span>Smarty is marking…' : last ? `Review and submit${icon('next', 19)}` : `Next Question${icon('next', 19)}`}</button></div>
</div>`;
}

export function gridSheetHTML() {
  const qs = state.questions, done = qs.filter(answered).length;
  return `<div class="sheet-backdrop" data-action="closeGrid"></div><section class="sheet" role="dialog" aria-modal="true" aria-labelledby="grid-h">
<div class="sheet-head"><h2 id="grid-h">Questions</h2><button class="icon-btn" data-action="closeGrid" aria-label="Close">${icon('x', 20)}</button></div>
<p class="muted">${done} of ${qs.length} answered${state.flags.size ? `, ${state.flags.size} flagged` : ''}. Tap a number to go there.</p>
<div class="qgrid">${qs.map((q, i) => `<button class="qdot${answered(q) ? ' is-done' : ''}${state.flags.has(q.id) ? ' is-flag' : ''}${i === state.qIndex ? ' is-here' : ''}" data-q="${i}" aria-label="Question ${i + 1}${answered(q) ? ', answered' : ''}${state.flags.has(q.id) ? ', flagged' : ''}">${i + 1}</button>`).join('')}</div>
<ul class="qlegend"><li><span class="qdot is-done"></span>Answered</li><li><span class="qdot is-flag"></span>Flagged</li><li><span class="qdot"></span>Not answered</li></ul>
<button class="btn primary big block" data-action="submit"${state.busy ? ' disabled' : ''}>${state.busy === 'submit' ? '<span class="spin"></span>Smarty is marking…' : `${icon('check', 20)}Submit test`}</button>
<p class="fine center">Unanswered questions score zero.</p></section>`;
}

export function viewResult(a) {
  const doc = state.docs.find(d => d.id === a.documentId) || null;
  const topics = topicPerformance(a, doc), sum = resultSummary(a);
  const verdict = a.percent >= 70 ? ['Great work!', 'good', 'checkCircle'] : a.percent >= 40 ? ['Good effort', 'mid', 'target'] : ['Keep practising', 'low', 'bulb'];
  const grades = new Map(a.grades.map(g => [g.id, g]));
  const review = state.showReview ? `<h2 class="section-h" id="review">Answers and solutions</h2><ol class="review-list">${a.questions.map((q, i) => {
    const g = grades.get(q.id), got = g?.awarded ?? 0, cls = got >= q.marks ? 'is-right' : got > 0 ? 'is-part' : 'is-wrong';
    const ans = a.answers[q.id];
    const yours = answerText(q, ans);
    return `<li class="rq ${cls}"><div class="rq-head"><h3>${i + 1}. ${esc(q.prompt)}</h3><span class="marks">${got < 0 ? '−' + Math.abs(got) : got}/${q.marks}</span></div>${a.timing?.qTimes?.[q.id] ? `<p class="fine q-time">${icon('clock', 13)} ${fmtDuration(a.timing.qTimes[q.id])} on this question</p>` : ''}${figureHTML(q)}
<dl><dt>Your answer</dt><dd>${esc(yours)}</dd>${q.type !== 'written' ? `<dt>Correct</dt><dd>${esc(correctText(q))}</dd>` : ''}<dt>Marked by</dt><dd>${esc(METHOD[g?.method] || g?.method || '')}</dd>${g?.feedback ? `<dt>Feedback</dt><dd>${esc(g.feedback)}</dd>` : ''}</dl>${g?.method === 'AI provisional' ? `${AI_NOTE}<button class="link-btn sm" data-airep="grade:${esc(a.id)}:${esc(q.id)}">${icon('flag', 14)} Report this AI mark</button>` : ''}
<details><summary>${icon('smarty', 15)} Smarty explains: answer and source</summary><div class="solution"><p>${esc(q.solution)}</p><p><b>From:</b> ${esc(q.source)}${q.sourceVerified === false ? ' (this label wasn’t found in your document, so check it)' : ''}</p>${q.type === 'written' ? `<p><b>Marking points:</b> ${esc(q.rubric)}</p>` : ''}</div></details>
${q.type === 'written' ? `<label class="adjust">Your mark out of ${q.marks}<input class="input" type="number" inputmode="numeric" min="0" max="${q.marks}" step="1" data-adjust="${esc(q.id)}" value="${got}"></label>` : ''}</li>`;
  }).join('')}</ol>${a.questions.some(q => q.type === 'written') ? `<button class="btn primary block" data-action="adjust">${icon('check', 18)}Save marks</button>` : ''}` : '';
  return `${backHead(state.review ? 'Past result' : 'Test Complete', `<button class="icon-btn" data-action="shareResult" aria-label="Share result" title="Share">${icon('share', 20)}</button>`, true)}<div class="view narrow result">
<section class="score">${ringSVG(a.percent)}<span class="verdict ${verdict[1]}">${icon(verdict[2], 18)}${verdict[0]}</span>
<p class="muted center">${esc(attemptTitle(a))}<br>${esc(fmtDateTime(a.submittedAt))}</p></section>
<section class="stats3"><div class="stat"><b>${sum.questions}</b><span>Questions</span></div><div class="stat good"><b>${sum.correct}</b><span>Correct</span></div><div class="stat"><b>${a.timing ? fmtDuration(a.timing.activeMs) : fmtTime(sum.ms)}</b><span>Time taken${a.timing?.limitMin ? ` of ${a.timing.limitMin} min` : a.timing ? ' (no limit)' : ''}</span></div></section>
${a.exam ? `<div class="status ok">${icon('trophy', 20)}<p>${esc(a.exam.profileName)} style · ${esc(a.exam.levelName || '')}. Marks ${a.earned}/${a.total}${a.grades.some(g => g.awarded < 0) ? `, including ${a.grades.filter(g => g.awarded < 0).reduce((x, g) => x + g.awarded, 0).toFixed(2).replace(/\.?0+$/, '')} for wrong answers` : ''}.</p></div>` : ''}
${a.provisional ? `<div class="status warn">${icon('info', 20)}<p>Written answers have an AI first opinion. Check them under Review answers and change any mark.</p></div>` : ''}
<section class="card topics"><h2>Topic performance</h2><ul>${topics.map(t => `<li><div class="topic-row"><span>${esc(t.topic)}</span><b>${t.percent}%</b></div><span class="tbar ${t.percent >= 70 ? 'good' : t.percent >= 50 ? 'mid' : 'low'}"><span style="width:${Math.max(t.percent, 2)}%"></span></span></li>`).join('')}</ul></section>
<div class="result-actions"><button class="btn outline big" data-action="toggleReview">${state.showReview ? 'Hide answers' : 'Review answers'}</button><button class="btn primary big" data-action="newTest"${doc ? '' : ' disabled'}>Generate new test</button></div>
${review}</div>`;
}

export function gotoQ(i) { state.qIndex = Math.max(0, Math.min(state.questions.length - 1, i)); state.showGrid = false; saveDraft(); render(); window.scrollTo(0, 0); }

export async function openAttempt(id) {
  const a = await db.attempts.get(id);
  if (!a) throw Error('That result could not be found.');
  Object.assign(state, { review: a, showReview: false });
  go('test');
  state.review = a;
  render();
}

export async function submit() {
  if (!state.questions || state.busy || state.result) return;
  state.busy = 'submit';
  if (state.view === 'test') render();
  try {
    saveDraft();
    const doc = current(), { questions } = state, answers = { ...state.answers };
    const grades = state.examMeta?.profileId
      ? questions.filter(q => q.type !== 'written').map(q => { const n = scoreQuestion(q, answers[q.id]); return { id: q.id, awarded: n, max: q.marks, method: 'answer key', feedback: n >= q.marks ? 'Correct answer.' : n > 0 ? 'Partly correct: some correct options were left out.' : n < 0 ? `Wrong: ${neg(q.negative)} marks.` : 'Not answered or not correct.' }; })
      : gradeMCQ(questions, answers);
    const written = questions.filter(q => q.type === 'written');
    if (written.length) {
      try {
        if (!aiAvailable()) throw Error('no AI key or AI server is set');
        if (!state.aiConsent) throw Error('sending answers to the AI was not confirmed');
        if (!aiAllowedQuiet()) throw Error(isAdult() ? 'online AI was not allowed' : 'online AI marking needs the 18+ confirmation');
        if (!usingServer() && !navigator.onLine) throw Error('you are offline');
        grades.push(...await gradeWritten(doc, aiConfig(), questions, answers));
      } catch (e) {
        grades.push(...written.map(q => ({ id: q.id, awarded: 0, max: q.marks, method: 'self assessment pending', feedback: 'Automatic marking was not available. Compare your answer with the model answer, then enter your own mark.' })));
        state.error = 'Mark your written answers yourself: ' + e.message + '.';
      }
    }
    const attempt = makeAttempt(state.doc, questions, answers, state.startedAt, Date.now(), grades, doc?.name || '');
    attempt.timing = { limitMin: examMinutes(), activeMs: activeMs(state.startedAt, Date.now(), state.pauses || []), qTimes: { ...(state.qTimes || {}) }, perQ: state.examMeta?.timing?.perQ || 0 };
    if (state.examMeta?.profileId) { attempt.exam = state.examMeta; attempt.percent = Math.max(0, attempt.percent); }
    await saveAttempt(attempt);
    state.attempts = await getAttempts();
    Object.assign(state, { result: attempt, showGrid: false, showReview: false });
    sessionStorage.removeItem(draftKey(state.doc));
    await recordTrace(traceFromAttempt(attempt, topicPerformance(attempt, doc), attempt.exam ? 'exam' : 'test')).catch(() => {});
    const made = await mistakeCards(attempt).catch(() => 0);
    if (made && !state.error) state.notice = `${plural(made, 'flashcard')} made from the questions you got wrong. Find ${made === 1 ? 'it' : 'them'} in Flashcards and Mistakes.`;
  } catch (e) { state.autoFailed = true; throw e; } finally { state.busy = ''; }
  if (state.view !== 'test') go('test', { keep: true }); else { render(); window.scrollTo(0, 0); }
}

export function timeUp() {
  state.timeUp = Date.now();
  render();
  const finish = () => { if (!state.timeUp || !examLive()) return; state.timeUp = 0; submit().catch(fail); };
  clearTimeout(state.timeUpT);
  state.timeUpT = setTimeout(finish, 10000);
}

export function updateTimer() {
  if (!examLive() || state.busy) return;
  const now = Date.now(), delta = now - (state.lastTick || now); state.lastTick = now;
  if (state.timeUp) { const b = document.querySelector('[data-tu]'); if (b) b.textContent = Math.max(0, 10 - Math.floor((now - state.timeUp) / 1000)); return; }
  if (isPaused()) return;
  const q = state.questions[Math.min(state.qIndex, state.questions.length - 1)], perQ = state.examMeta?.timing?.perQ || 0;
  state.qTimes = tickQuestion(state.qTimes || {}, q?.id, delta);
  if (q && questionExpired(state.qTimes, q.id, perQ) && !(state.qExpired || []).includes(q.id)) {
    state.qExpired = [...(state.qExpired || []), q.id];
    if (state.qIndex < state.questions.length - 1) { state.qIndex++; toast('Time for that question is up — moved to the next one.', 'warn'); render(); }
  }
  const lim = examMinutes(), w = dueWarning(timeLeft(), state.warned || [], lim);
  if (w) { state.warned = [...(state.warned || []), ...[600, 300, 60].filter(x => x >= w)]; toast(`${w / 60} minute${w === 60 ? '' : 's'} left.`, w === 60 ? 'error' : 'warn'); chime(false); saveDraft(); }
  const left = timeLeft(), txt = fmtTime(left);
  const t = document.getElementById('timer-text');
  if (t) t.textContent = txt;
  const arc = document.getElementById('timer-arc');
  if (arc) { const c = 2 * Math.PI * 54; arc.setAttribute('stroke-dashoffset', (c * (1 - Math.max(0, left) / (examMinutes() * 60000))).toFixed(2)); arc.classList.toggle('is-low', left < 300000); }
  document.querySelectorAll('[data-timer-badge]').forEach(b => { b.textContent = txt; });
  if (examMinutes() && left <= 0 && !state.autoFailed && !state.timeUp) timeUp();
}

export { BLANK_SECTION, normalizeTiming, profileFromPattern };

ui.submit = submit;
ui.updateTimer = updateTimer;
