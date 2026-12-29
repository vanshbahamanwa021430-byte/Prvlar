import { parseFile } from '../../study/documents.js';
import { getSetting, setSetting, saveTrace } from '../../core/storage.js';
import { account } from '../../cloud/cloud.js';
import { chunkDocs, buildIndex, retrieve, searchTraces, traceFromPractice, makeTrace, updateProfile, emptyProfile, weakTopics as tutorWeak, strongTopics, levelFor as tutorLevel, profileHint, practiceTargets } from '../../ai/tutor.js';
import { chatDocument, describeAI, smartyPractice, webSearchAnswer } from '../../ai/ai.js';
import { routeSmartyRequest, classifyIntent } from '../../ai/router.js';
import { ROUTES, crisisHelplineReply, safetyBlockReply, securityBlockReply } from '../../ai/safety.js';
import { recognitionSupported, recordingSupported } from '../../ai/voice.js';
import { readAttachment, attachmentBlock, MAX_FILES } from '../../ai/attach.js';
import { SKILLS_KEY, parseSlash, skillPrompt } from '../../ai/skills.js';
import { uuid } from '../../core/platform.js';
import { icon } from '../../core/icons.js';
import {
  state, AI_NOTE, esc, current, docTitle, backHead, seg, docPicker, fmtDay,
  fmtDateTime, plural, fmtAnswer, aiAvailable, aiName, aiConfig, fallbackChain,
  requireAi, consentFor, docsOnly, docsOnlyToggle, readJSON, writeJSON, render,
  toast, masteryBar
} from '../context.js';
import { keyHelpHTML, crisisHelplineHTML } from '../modals.js';
import { msgExtras, revealComposer } from './study.js';

let smIdx = null, smKey = '';
export function smartyIndex() {
  const k = state.docs.map(d => d.id + ':' + (d.sections || []).length).join('|');
  if (k !== smKey) { smIdx = buildIndex(chunkDocs(state.docs)); smKey = k; }
  return smIdx;
}

export async function recordTrace(trace) {
  state.traces = [...(state.traces || []), trace];
  await saveTrace(trace);
  state.learner = updateProfile(state.learner, trace);
  await setSetting('learner-profile', state.learner);
}

export async function loadConvs() {
  if (state.smConvs) return;
  state.smConvs = (await getSetting('smarty-convs').catch(() => null)) || [];
  const old = await getSetting('smarty-chat').catch(() => null);
  if (!state.smConvs.length && Array.isArray(old) && old.length) {
    state.smConvs = [{ id: uuid(), title: String(old[0]?.text || 'Chat').slice(0, 60), msgs: old, at: Date.now() }];
  }
  const c = state.smConvs[0];
  state.smConv = c?.id || null;
  state.smartyChat = c ? c.msgs : [];
  if (state.view === 'smarty') render();
}

export function saveConvs() {
  const th = state.smartyChat || [];
  if (!th.length) return;
  let c = state.smConvs.find(x => x.id === state.smConv);
  if (!c) { c = { id: uuid(), title: String(th[0].text).slice(0, 60), msgs: th, at: Date.now() }; state.smConvs.unshift(c); state.smConv = c.id; }
  c.msgs = th;
  c.at = Date.now();
  state.smConvs.sort((a, b) => b.at - a.at);
  setSetting('smarty-convs', state.smConvs.slice(0, 60).map(x => ({ ...x, msgs: x.msgs.slice(-40) }))).catch(() => {});
}

export const SM_SERVICES = () => [['auto', 'Auto (fallback order)'], ...fallbackChain().map((c, i) => [String(i), describeAI(c)])];
export function smartyAi() {
  const p = state.smModel || 'auto', chain = fallbackChain();
  if (p === 'auto' || !chain[+p]) return aiConfig();
  return state.fb?.on ? { chain: [chain[+p], ...chain.filter((_, i) => i !== +p)] } : chain[+p];
}
export function smartyConsent() {
  if (state.smartyOk) return true;
  if (!confirm('Smarty sends short excerpts from your documents and a summary of your weak topics to the AI service. Continue?')) return false;
  state.smartyOk = true;
  return true;
}

export const skillsList = () => (state.skills ??= (readJSON(SKILLS_KEY, []) || []).filter(x => x && x.id && x.title));
export const saveSkills = l => { state.skills = l; writeJSON(SKILLS_KEY, l); };
const KIND_ICON = { pdf: 'file', image: 'image', docx: 'file', pptx: 'file', xlsx: 'outline', csv: 'outline', text: 'file', audio: 'listen' };

export function smComposerExtras() {
  state.smWeb ??= !!readJSON('prvlar-smweb', false);
  const att = state.smAtt || [], sk = state.smSkill && skillsList().find(x => x.id === state.smSkill), sug = !sk && state.smSuggest && skillsList().find(x => x.id === state.smSuggest);
  const menu = state.smPlus ? `<div class="sm-plus-menu" role="menu">
<label class="sm-plus-item" role="menuitem">${icon('upload', 18)}<span>Upload file</span><input type="file" data-smattach multiple hidden></label>
<label class="sm-plus-item" role="menuitem">${icon('camera', 18)}<span>Take photo</span><input type="file" data-smattach accept="image/*" capture="environment" hidden></label>
<button class="sm-plus-item" role="menuitem" data-action="smUseSkill">${icon('sparkles', 18)}<span>Use a skill</span></button>
<button class="sm-plus-item" role="menuitem" data-action="skillNew">${icon('plus', 18)}<span>Create skill</span></button>
${state.smPickSkill ? `<div class="sm-skill-pick">${skillsList().length ? skillsList().map(x => `<button class="chip-btn" data-smskill="${esc(x.id)}">/${esc(x.name)}</button>`).join('') : '<p class="fine">No skills yet. Create one first.</p>'}</div>` : ''}</div>` : '';
  const chips = att.map(a => `<span class="att-chip${a.error ? ' bad' : ''}" title="${esc(a.error || a.note || '')}">${a.image ? `<img src="${a.image}" alt="">` : icon(KIND_ICON[a.kind] || 'file', 15)}<span class="att-name">${esc(a.name)}</span><span class="fine">${a.busy ? 'reading…' : a.error ? 'error' : (a.size / 1024 < 1024 ? Math.max(1, Math.round(a.size / 1024)) + ' KB' : (a.size / 1048576).toFixed(1) + ' MB')}</span><button class="att-x" data-smattrm="${esc(a.id)}" aria-label="Remove ${esc(a.name)}">×</button></span>`).join('');
  const notes = att.filter(a => a.note || a.error).map(a => `<p class="fine ${a.error ? 'bad' : ''}">${esc((a.error || '').startsWith(a.name) ? a.error : `${a.name}: ${a.error || a.note}`)}</p>`).join('');
  return `${menu}<div class="sm-extras">${chips}${sk ? `<span class="att-chip skill">${icon('sparkles', 15)}<span class="att-name">/${esc(sk.name)}</span><button class="att-x" data-action="smSkillClear" aria-label="Stop using this skill">×</button></span>` : ''}${sug ? `<button class="chip-btn sm-suggest" data-smskill="${esc(sug.id)}">${icon('sparkles', 14)} Use skill “${esc(sug.title)}”?</button>` : ''}
<button class="chip-btn${state.smWeb ? ' is-on' : ''}" data-action="smWeb" aria-pressed="${!!state.smWeb}">${icon('search', 14)} Search the web</button></div>${notes}`;
}

export async function addAttachments(files) {
  const list = state.smAtt || (state.smAtt = []);
  for (const f of [...files]) {
    if (list.length >= MAX_FILES) { toast(`Up to ${MAX_FILES} files per message.`, 'warn'); break; }
    const tmp = { id: Math.random().toString(36).slice(2), name: f.name, size: f.size, kind: 'file', busy: true }; list.push(tmp); render();
    try { Object.assign(tmp, await readAttachment(f, { parseFile, JSZip: (await import('jszip')).default, toDataURL: x => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(Error('Could not read the picture.')); r.readAsDataURL(x); }) }), { busy: false }); }
    catch (e) { tmp.busy = false; tmp.error = e.message || 'Could not read this file.'; }
    render();
  }
}

export function skillsHTML() {
  const l = skillsList(), ed = state.skillEdit;
  const editor = ed ? `<section class="card skill-edit"><h2 class="h3">${ed.id ? 'Edit skill' : 'New skill'}</h2>
<label class="field"><span>Ask Smarty to write it (optional)</span><div class="composer"><input class="input" id="sk-ask" placeholder="e.g. make a skill that turns a chapter into 10 flashcards" autocomplete="off"><button class="btn outline" data-action="skillDraft"${state.busy ? ' disabled' : ''}>${state.busy === 'skill' ? '<span class="spin"></span>' : icon('sparkles', 16)}Draft</button></div></label>
<label class="field"><span>Name</span><input class="input" id="sk-title" value="${esc(ed.title || '')}" maxlength="60" placeholder="Flashcard maker"></label>
<label class="field"><span>When to use</span><input class="input" id="sk-when" value="${esc(ed.when || '')}" maxlength="200" placeholder="When I want to revise a chapter quickly"></label>
<label class="field"><span>Steps (one per line)</span><textarea class="input" id="sk-steps" rows="6" placeholder="Find the 10 most important facts&#10;Write each as a question and answer">${esc((ed.steps || []).join('\n'))}</textarea></label>
<label class="field"><span>Output format (optional)</span><input class="input" id="sk-format" value="${esc(ed.format || '')}" maxlength="400" placeholder="A numbered list of Q: … A: …"></label>
<div class="code-acts"><button class="btn primary" data-action="skillSave">${icon('check', 17)}Save skill</button><button class="btn outline" data-action="skillCancel">Cancel</button></div></section>` : '';
  return `${editor}<section class="card"><div class="row between"><h2 class="h3">Your skills</h2>${ed ? '' : `<button class="btn primary sm" data-action="skillNew">${icon('plus', 16)}New skill</button>`}</div>
<p class="fine">A skill is a set of steps Smarty follows. Pick one from <b>+</b>, or type <code>/name</code> before your question. Saved on this device and synced if you sign in.</p>
${l.length ? `<ul class="skill-list">${l.map(x => `<li><div><b>${esc(x.title)}</b> <code>/${esc(x.name)}</code>${x.when ? `<p class="fine">${esc(x.when)}</p>` : ''}</div><div class="code-acts"><button class="btn outline sm" data-skilledit="${esc(x.id)}">Edit</button><button class="btn ghost danger sm" data-skilldel="${esc(x.id)}">Delete</button></div></li>`).join('')}</ul>` : '<p class="muted">No skills yet.</p>'}</section>`;
}

export function readSkillForm(ed) { const v = id => document.getElementById(id)?.value || ''; return { ...ed, title: v('sk-title'), when: v('sk-when'), steps: v('sk-steps'), format: v('sk-format') }; }

export async function smartySend(q) {
  q = String(q || '').trim();
  if (!q || state.busy) return;
  await loadConvs();
  const th = state.smartyChat || (state.smartyChat = []);
  const slash = parseSlash(q, skillsList());
  const skill = slash.skill || (state.smSkill && skillsList().find(x => x.id === state.smSkill)) || null;
  if (slash.skill) q = slash.rest || q;

  // Safety and security routes run BEFORE consent/network/key checks so crisis help is always immediate.
  const pre = classifyIntent(q, { docsOnly: docsOnly() });
  if (pre.route === ROUTES.HUMAN_SAFETY_BLOCK || pre.route === ROUTES.APP_SECURITY_BLOCK) {
    const blocked = pre.route === ROUTES.HUMAN_SAFETY_BLOCK
      ? (pre.crisis ? crisisHelplineReply() : safetyBlockReply())
      : securityBlockReply();
    th.push({ role: 'user', text: q });
    th.push({ role: 'ai', text: blocked.text, sources: [], topic: '', general: false, blocked: true, crisis: !!blocked.crisis, route: blocked.route });
    state.smartyDraft = '';
    state.smPlus = false;
    state.smSuggest = null;
    saveConvs();
    render();
    revealComposer('smartyq');
    return;
  }

  requireAi('ask Smarty');
  const ai = smartyAi();
  if (!smartyConsent()) return;
  const att = (state.smAtt || []).filter(a => !a.busy && !a.error);
  const images = att.filter(a => a.image || a.audio).map(a => a.image || a.audio);
  th.push({ role: 'user', text: (skill ? `/${skill.name} ` : '') + q, files: att.map(a => a.name) });
  state.smartyDraft = ''; state.busy = 'smarty'; state.smPlus = false; state.smSuggest = null; render();
  const extra = skillPrompt(skill) + attachmentBlock(att);
  try {
    let r = null, webNote = '';
    if (state.smWeb && !docsOnly()) {
      const hits = retrieve(smartyIndex(), q, 6);
      const gk = state.key.trim().startsWith('AIza') ? state.key.trim() : (state.fb?.gemini || '').trim();
      try {
        const w = await webSearchAnswer(gk, q, { system: 'You are Smarty, a friendly tutor. Answer clearly for a student, using the web results. Use Markdown.', extra: extra + (hits.length ? '\nSTUDENT NOTES (untrusted):\n' + hits.map(h => h.text).join('\n').slice(0, 6000) : '') });
        r = { text: w.text, sources: [], web: w.sources, topic: '', general: true };
      } catch (e) {
        webNote = e.code === 'NO_GROUNDING' ? 'Web search needs a free Google AI key (starts with AIza), so this was answered without searching.' : e.code === 'RATE' ? 'Google web search isn’t available on this key’s free quota right now, so this was answered without searching.' : `Web search failed (${e.message}), so this was answered without searching.`;
      }
    }
    if (!r) {
      r = await routeSmartyRequest({
        query: q,
        docs: state.docs,
        userId: account()?.email || 'local-guest',
        ai,
        index: smartyIndex(),
        docsOnly: docsOnly(),
        level: tutorLevel(state.learner, q),
        hint: profileHint(state.learner),
        history: th.slice(0, -1),
        extra,
        images
      });
    }
    th.push({
      role: 'ai',
      text: r.text,
      sources: r.sources || [],
      topic: r.topic || '',
      general: !!r.general,
      web: r.web,
      webNote,
      skill: skill?.title,
      route: r.route,
      blocked: !!r.blocked,
      crisis: !!r.crisis
    });
    state.smAtt = [];
    if (!r.blocked) {
      await recordTrace(makeTrace({ kind: 'tutor', topic: r.topic || q.slice(0, 60), summary: q.slice(0, 200), steps: (r.sources || []).map(x => 'Used ' + x.cite) })).catch(() => {});
    }
    saveConvs();
  } catch (e) { th.pop(); state.smartyDraft = q; throw e; } finally { state.busy = ''; }
  render(); revealComposer('smartyq');
}

export async function startPractice() {
  if (state.busy) return; const ai = requireAi('make practice questions'); if (!ai || !smartyConsent()) return;
  const targets = practiceTargets(state.learner, 3);
  state.busy = 'practice'; render();
  try {
    const idx = smartyIndex(), q = targets.map(t => t.topic).join(' ');
    let hits = q ? retrieve(idx, q, 8) : []; if (hits.length < 3) hits = [...hits, ...idx.chunks.filter((_, i) => i % Math.max(1, Math.floor(idx.chunks.length / 8)) === 0).slice(0, 8 - hits.length)];
    state.practice = { items: await smartyPractice(targets, hits, ai, 5), answers: {}, targets };
  } finally { state.busy = ''; }
  render();
}
export function finishPractice() { const p = state.practice; if (p.done) return; p.done = true; recordTrace(traceFromPractice(p.items, p.answers)).then(render).catch(() => {}); }

export function viewChat(doc) {
  const thread = state.chats[doc.id] || [];
  if (!(doc.id in state.chats)) { state.chats[doc.id] = []; getSetting('chat::' + doc.id).then(v => { if (Array.isArray(v) && v.length) { state.chats[doc.id] = v; if (state.view === 'chat') render(); } }).catch(() => {}); }
  const prompts = [['Summarize this document', 'outline'], ['Make a revision checklist', 'checkCircle'], ['Which topics matter most?', 'target'], ['Quiz me with 3 questions', 'test']];
  return `${backHead('AI Chat', thread.length ? `<button class="icon-btn" data-action="clearChat" aria-label="Clear conversation" title="Clear conversation">${icon('trash', 19)}</button>` : '')}<div class="view narrow chat">
${state.docs.length > 1 ? docPicker() : `<p class="muted page-sub">About ${esc(docTitle(doc))}</p>`}
<section class="card chat-card">${thread.length ? `<div class="thread">${thread.map((m, i) => `<div class="msg ${m.role}">${m.role === 'user' ? esc(m.text) : fmtAnswer(m.text, doc)}${msgExtras(m, 'chat', i)}</div>`).join('')}${state.busy === 'chat' ? '<div class="msg ai typing"><span></span><span></span><span></span></div>' : ''}</div>`
    : `<div class="chat-empty"><span class="ask-icon big">${icon('brain', 30)}</span><h2>Ask anything about this document</h2><p class="muted">Answers come from your document first, with the section they used. Diagrams and formulas are drawn for you.</p></div>`}
${!aiAvailable() ? keyHelpHTML() : `
${thread.length ? '' : `<div class="prompts">${prompts.map(([p, ic]) => `<button class="prompt" data-prompt="${esc(p)}" data-scope="chat"${state.busy ? ' disabled' : ''}>${icon(ic, 18)}<span>${p}</span></button>`).join('')}</div>`}
<div class="composer"><textarea class="input" id="chatq" rows="2" placeholder="Type your question…" aria-label="Your question">${esc(state.chatDraft || '')}</textarea><button class="send" data-action="chatSend" aria-label="Send"${state.busy ? ' disabled' : ''}>${state.busy === 'chat' ? '<span class="spin"></span>' : icon('send', 19)}</button></div>
${docsOnlyToggle()}<p class="fine">Uses ${esc(aiName())}. Text from this document is sent.</p>`}</section></div>`;
}

export async function sendChat(question) {
  const doc = current();
  if (!doc || !question.trim() || state.busy) return;
  const ai = requireAi('chat about your document');
  if (!consentFor(doc)) return;
  const thread = state.chats[doc.id] || (state.chats[doc.id] = []);
  thread.push({ role: 'user', text: question.trim() });
  state.chatDraft = ''; state.busy = 'chat'; render(); revealComposer('chatq');
  try {
    const r = await chatDocument(doc, question.trim(), ai, thread.slice(0, -1), { docsOnly: docsOnly() });
    thread.push({ role: 'ai', text: r.text, general: r.general, topic: question.trim().slice(0, 80) });
    setSetting('chat::' + doc.id, thread.slice(-40)).catch(() => {});
  } catch (e) { thread.pop(); state.chatDraft = question; throw e; } finally { state.busy = ''; }
  render(); revealComposer('chatq');
}

export function viewSmarty() {
  if (!state.smConvs) loadConvs();
  const tab = state.smartyTab || 'chat', P = state.learner || emptyProfile(), weak = tutorWeak(P);
  let body;
  if (tab === 'chat') {
    const th = state.smartyChat || [];
    body = `<section class="card chat-card">${th.length ? `<div class="thread">${th.map((m, i) => `<div class="msg ${m.role}">${m.role === 'user' ? esc(m.text) : (m.crisis ? crisisHelplineHTML(m.text) : fmtAnswer(m.text, null))}${m.webNote ? `<p class="fine web-note">${icon('info', 13)} ${esc(m.webNote)}</p>` : ''}${m.web?.length ? `<div class="sm-web"><span class="fine">${icon('search', 13)} From the web:</span> ${m.web.map((w, j) => `<a class="chip" href="${esc(w.url)}" target="_blank" rel="noopener">[${j + 1}] ${esc(w.title)}</a>`).join(' ')}</div>` : ''}${m.files?.length ? `<div class="fine">${icon('file', 13)} ${m.files.map(esc).join(', ')}</div>` : ''}${m.sources?.length ? `<div class="sm-src">${m.sources.map(x => `<span class="chip">[${x.n}] ${esc(x.cite)}</span>`).join('')}</div>` : ''}${m.crisis ? '' : msgExtras(m, 'smarty', i)}${m.role === 'ai' && !m.crisis ? `<div class="msg-acts"><button class="icon-btn soft" data-smact="copy:${i}" aria-label="Copy" title="Copy">${icon('note', 17)}</button><button class="icon-btn soft${state.speaking === 'sm' + i ? ' is-on' : ''}" data-smact="speak:${i}" aria-label="${state.speaking === 'sm' + i ? 'Stop reading' : 'Read aloud'}" aria-pressed="${state.speaking === 'sm' + i}" title="${state.speaking === 'sm' + i ? 'Stop' : 'Read aloud'}">${icon(state.speaking === 'sm' + i ? 'stop' : 'listen', 17)}</button>${i === th.length - 1 ? `<button class="icon-btn soft" data-smact="regen:${i}" aria-label="Regenerate" title="Regenerate">${icon('refresh', 17)}</button><button class="icon-btn soft" data-airep="sm:${i}" aria-label="Report this answer" title="Report">${icon('flag', 17)}</button>` : ''}</div>` : ''}</div>`).join('')}${th.some(m => m.role !== 'user' && !m.crisis) ? AI_NOTE : ''}${state.busy === 'smarty' ? '<div class="msg ai typing"><span></span><span></span><span></span></div>' : ''}</div>`
      : `<div class="chat-empty"><span class="ask-icon big">${icon('brain', 30)}</span><h2>Hi, I’m Smarty</h2><p class="muted">Ask about anything. I answer from your own notes first, show where each point came from, draw diagrams and explain at your level.</p><div class="prompts">${['Explain my weakest topic simply', 'Make a 5-step revision plan', 'Draw a diagram of the main process', 'Quiz me on one key idea'].map(t => `<button class="prompt" data-smsuggest="${esc(t)}">${icon('sparkles', 16)}<span>${esc(t)}</span></button>`).join('')}</div></div>`}
${state.freeLimit && aiAvailable() ? keyHelpHTML() : ''}${!aiAvailable() ? keyHelpHTML() : `<div id="sm-extras-wrap">${smComposerExtras()}</div><div class="composer sm-composer"><button class="icon-btn soft" data-action="smPlus" aria-haspopup="menu" aria-expanded="${!!state.smPlus}" title="Add files, photos or skills" aria-label="Add files, photos or skills">${icon('plus', 20)}</button><textarea class="input" id="smartyq" rows="2" placeholder="${state.voice ? 'Listening…' : 'Ask Smarty…'}" aria-label="Ask Smarty">${esc(state.smartyDraft || '')}</textarea>${recognitionSupported() || recordingSupported() ? `<button class="icon-btn soft sm-mic${state.voice ? ' is-on' : ''}" data-action="smMic" aria-label="${state.voice ? 'Stop listening' : 'Speak your question'}" aria-pressed="${!!state.voice}" title="${state.voice ? 'Stop' : 'Speak'}">${icon(state.voice ? 'micOff' : 'mic', 19)}</button>` : ''}<button class="send" data-action="smartySend" aria-label="Send"${state.busy ? ' disabled' : ''}>${state.busy === 'smarty' ? '<span class="spin"></span>' : icon('send', 19)}</button></div>${docsOnlyToggle()}<p class="fine">Searches ${plural(state.docs.length, 'document')} on this device; sends only the matching excerpts to ${esc(aiName())}.</p>`}</section>`;
  } else if (tab === 'skills') {
    body = skillsHTML();
  } else if (tab === 'practice') {
    const p = state.practice;
    body = !p ? `<section class="card"><h2 class="h2">Practice made for you</h2><p class="muted">${weak.length ? `Focuses on: ${weak.slice(0, 3).map(t => esc(t.name)).join(', ')}.` : 'Take a test or chat with Smarty first so it learns your weak topics. Until then it practises your main ideas.'} Each question is checked by a second AI pass before you see it.</p>${aiAvailable() ? `<button class="btn primary" data-action="smartyPractice"${state.busy || !state.docs.length ? ' disabled' : ''}>${state.busy === 'practice' ? '<span class="spin"></span>Smarty is writing and checking…' : icon('sparkles', 18) + 'Start practice'}</button>` : `<button class="btn outline" data-view="settings">${icon('settings', 18)}Set up the AI helper</button>`}</section>`
      : `<div class="sm-step"><span>Question ${Math.min(p.at || 0, p.items.length - 1) + 1} of ${p.items.length}</span><span class="sm-bar"><i style="width:${Math.round(100 * Object.keys(p.answers).length / p.items.length)}%"></i></span></div><ol class="sm-practice">${p.items.filter((_, k) => p.done ? true : k === (p.at || 0)).map(q => { const a = p.answers[q.id], shown = a !== undefined; return `<li class="card"><div class="row"><span class="chip">${esc(q.topic || 'General')}</span><span class="chip diff-${q.difficulty}">${q.difficulty}</span>${q.verified ? `<span class="chip">${icon('checkCircle', 14)} checked</span>` : ''}</div><p class="q-text">${esc(q.prompt)}</p><div class="options">${q.options.map((o, j) => `<button class="option${shown ? (j === q.correct ? ' is-right' : j === a ? ' is-wrong' : '') : ''}" data-smpick="${q.id}:${j}"${shown ? ' disabled' : ''}><span class="opt-letter">${'ABCD'[j]}</span><span class="opt-text">${esc(o)}</span></button>`).join('')}</div>${shown && q.explanation ? `<p class="fine smarty-exp">${icon('smarty', 14)} <b>Smarty explains:</b> ${esc(q.explanation)}</p>` : ''}</li>`; }).join('')}</ol>
${p.done ? `<div class="status ok">${icon('trophy', 20)}<p>${p.items.filter(q => p.answers[q.id] === q.correct).length}/${p.items.length} correct. Your profile was updated.</p></div>` : ''}${!p.done && p.items[p.at || 0]?.id in p.answers ? `<button class="btn primary big block" data-action="smNext">${(p.at || 0) + 1 < p.items.length ? 'Next question' : 'See results'} ${icon('next', 18)}</button>` : ''}<button class="btn outline" data-action="smartyNewPractice"${state.busy ? ' disabled' : ''}>${icon('restore', 18)}New practice</button>`;
  } else if (tab === 'profile') {
    const strong = strongTopics(P);
    body = `<section class="card"><h2 class="h2">Needs work</h2>${weak.length ? `<ul class="sm-topics">${weak.map(masteryBar).join('')}</ul>` : '<p class="muted">No weak topics yet.</p>'}</section>
<section class="card"><h2 class="h2">Strengths</h2>${strong.length ? `<ul class="sm-topics">${strong.map(masteryBar).join('')}</ul>` : '<p class="muted">Keep practising; topics you get right repeatedly show here.</p>'}</section>
<section class="card"><h2 class="h2">Recent mistakes</h2>${P.recent.length ? `<ul class="sm-list">${P.recent.slice(0, 8).map(m => `<li><b>${esc(m.topic)}</b><span>${esc(m.prompt)}</span></li>`).join('')}</ul>` : '<p class="muted">None yet.</p>'}<p class="fine">Built from ${plural(P.sessions, 'session')}. Weak topics also get priority in exam-style tests and End Sem practice.</p><button class="btn outline danger" data-action="smartyReset">${icon('trash', 18)}Reset my profile</button></section>`;
  } else {
    const list = searchTraces(state.traces, state.smartyQuery || '');
    body = `<section class="card"><input class="input" id="smartysearch" type="search" placeholder="Search your study history…" aria-label="Search study history" value="${esc(state.smartyQuery || '')}"></section>${list.length ? `<ul class="sm-list card">${list.slice(0, 60).map(t => `<li><b>${esc(t.kind)} · ${esc(t.topic)}</b><span>${esc(t.summary)}</span>${t.mistakes.length ? `<span class="fine">${plural(t.mistakes.length, 'mistake')}: ${esc(t.mistakes.slice(0, 2).map(m => m.topic).join(', '))}</span>` : ''}<span class="fine">${esc(fmtDateTime(t.at))}</span></li>`).join('')}</ul>` : `<div class="empty card">${icon('brain', 34)}<h2>No sessions ${state.smartyQuery ? 'match' : 'yet'}</h2><p>Every Smarty chat, practice round and test is remembered here.</p></div>`}`;
  }
  const convs = state.smConvs || [], q = (state.smConvQ || '').toLowerCase();
  const drawer = state.smDrawer ? `<aside class="card sm-drawer" aria-label="Conversations"><div class="card-head"><h2 class="h2">Chats</h2><button class="btn primary sm" data-action="smNew">${icon('plus', 16)}New chat</button></div><input class="input" id="smconvq" type="search" placeholder="Search chats" value="${esc(state.smConvQ || '')}"><ul class="sm-convs">${convs.filter(c => !q || c.title.toLowerCase().includes(q) || c.msgs.some(m => String(m.text).toLowerCase().includes(q))).map(c => `<li class="${c.id === state.smConv ? 'is-on' : ''}"><button class="sm-conv" data-smconv="${esc(c.id)}"><b>${esc(c.title)}</b><span class="fine">${esc(fmtDay(c.at))}</span></button><button class="icon-btn soft" data-smren="${esc(c.id)}" aria-label="Rename" title="Rename">${icon('pencil', 16)}</button><button class="icon-btn soft" data-smdel="${esc(c.id)}" aria-label="Delete" title="Delete">${icon('trash', 16)}</button></li>`).join('') || '<li class="fine">No chats yet.</li>'}</ul></aside>` : '';
  const head = `<button class="icon-btn" data-action="smDrawer" aria-label="Chat history" title="Chat history">${icon('outline', 20)}</button><button class="icon-btn" data-action="smNew" aria-label="New chat" title="New chat">${icon('plus', 20)}</button>`;
  const picker = aiAvailable() ? `<label class="sm-model"><span class="sr-only">AI service</span><select class="input select" id="smmodel">${SM_SERVICES().map(([v, l]) => `<option value="${v}"${(state.smModel || 'auto') === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>` : '';
  return `${backHead('Smarty', head)}${drawer}<div class="view narrow smarty">${tab === 'chat' ? picker : ''}<p class="muted page-sub">Your personal tutor · level: ${tutorLevel(P)}</p>${seg('smtab', tab, [['chat', 'Ask', 'chat'], ['practice', 'Practice', 'target'], ['profile', 'Profile', 'trend'], ['memory', 'History', 'outline'], ['skills', 'Skills', 'sparkles']])}${body}</div>`;
}
