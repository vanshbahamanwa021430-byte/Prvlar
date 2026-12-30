import { parseFile, outline, contextInfo } from '../study/documents.js';
import { flowchartSVG, childrenMap, chartNodes } from '../study/flowchart.js';
import { buildPlan } from '../exams/examprofile.js';
import { BLANK_SECTION, profileFromPattern } from '../exams/patternbuilder.js';
import { normalizeTiming, resolveMinutes, canPause } from '../exams/timing.js';
import { db, wipeDevice, saveDocument, getDocuments, saveAttempt, getAttempts, setSetting, exportAll, importAll, deleteCard, savePlan, deletePlan, getProfiles, deleteProfile, clearTraces, saveBlob } from '../core/storage.js';
import { generateExam, explainSection, testConnection, describeAI, providerFor, organiseMap, organiseSize, makeFlashcards, fetchModels, generatePlanExam, draftSkill, reportsConfigured } from '../ai/ai.js';
import { emptyProfile, weakTopics as tutorWeak } from '../ai/tutor.js';
import { isNative, platform, saveTextFile, shareText, openExternal, downloadAndInstallApk, uuid } from '../core/platform.js';
import { addRole, removeRole, roleList, ROLES, addOwner, removeOwner, logs, clearCrashes, setFlag, maskSecrets } from '../cloud/devlog.js';
import { afterSignIn, afterGuest, afterSignOut } from '../cloud/gate.js';
import { account, grantDrive, signIn, signOut, syncNow, deleteCloudData, setPassphrase, setSyncPrefs, hasPassphrase, startAutoSync } from '../cloud/cloud.js';
import { isPackEnvelope } from '../cloud/ownerpack.js';
import { RELEASES_PAGE } from '../cloud/update.js';
import { newCard, cardFromQuestion } from '../study/srs.js';
import { dayKey, daysUntil, errorEntries, nextPhase } from '../study/progress.js';
import { permission, askPermission, exactAlarm, askExactAlarm } from '../study/notify.js';
import { playAmbient, setAmbientVolume, stopAmbient } from '../study/sound.js';
import { music, loadSpotify, addLocalFiles, playLocal, removeLocal, musicPlay, musicPause, openSpotifyApp } from '../study/music.js';
import { enqueue as repEnqueue, enqueueProblemReport as repEnqueueProblem, fetchOwnerReports, wasSent as repWasSent } from '../cloud/reportsync.js';
import { confirmAdult, clearAdult, isAdult } from '../cloud/age.js';
import { makeReport, addReport, setStatus as setRepStatus, exportReports, deleteAllReports } from '../ai/aireport.js';
import { conceptNodes, acceptPrereqs, PREREQ_PROMPT } from '../study/livemap.js';
import { setCrashEnabled, reports as crashReports, reportText as crashText } from '../cloud/crashlog.js';
import { encryptJSON, decryptJSON } from '../cloud/sync.js';
import { buildStudyPlan, toggleTask } from '../study/countdown.js';
import { recognitionSupported, recordingSupported, listen as voiceListen, record as voiceRecord } from '../ai/voice.js';
import { normalizeSkill, upsertSkill, removeSkill, suggestSkill } from '../ai/skills.js';
import { PUBLIC_REPORT_EMAIL, allowReport, issueUrl, mailtoUrl, reportText, parseCsv } from '../cloud/report.js';
import { PROBLEMS, starter, nextHint } from '../code/code.js';
import { createTextBlock, createHandwritingBlock } from '../notes/model.js';
import { smartyJson } from '../ai/ai.js';
import { icon } from '../core/icons.js';
import {
  VERSION, BUILD_ID, VIEWS, app, state, runtime, ui, ED, esc,
  current, docById, curDoc, docTitle, fileTitle, noteKey, explainKey, askKey,
  shown, answered, isWide, isDark, withoutTitle, plural,
  readJSON, writeJSON, loadPrefs, saveAi, saveView, persistNotes, saveKey, saveFb,
  saveTiming, applyTheme, applyGlassBg, pickGlassBg, applyReading, applyUiSize,
  toggleSpeak, usingServer, preset, aiAvailable, aiConfig, aiAllowedQuiet, requireAi, aiName,
  requireAdult, canDo, refreshOwner, reloadStudyData, reloadAll, refresh, addCards,
  mistakeCards, today, nodeForSource, nodeForTopic, toast, fail, run, go, goBack,
  selectDoc, openSection, refreshProgress, render, saveDraft,
  fmtMin
} from './context.js';
import { readScreen, smEvRun, closeDrawer, updateDrawerInPlace, renderGuideLayer } from './shell.js';
import {
  direction, mapOpts, setStructure, deleteDoc, mapMarkdown, sendAsk,
  findImage, showFigure, zoomImage, readSelection, selButton, runSelExplain
} from './views/study.js';
import {
  createNewStudyNote, removeStudyNote, getActiveNote, persistNoteNow,
  scheduleSaveNote, triggerScanNotes, startWebCamera, stopCameraStream,
  captureWebCameraFrame, addScanModalFiles, closeScanCamModal, processScanCamModal,
  exportScannedPdf, removeNoteBlock, moveNoteBlock, openScanZoom
} from './views/notes.js';
import {
  pick, pickedProfile, addPaperFiles, saveProfileAndUse, pbSummary, myUni,
  papersActions, examActions, attachFigures, openAttempt, gotoQ, submit, wordCount
} from './views/test.js';
import {
  startReview, gradeCard, retryResult, rescheduleReminders,
  countdownText, focusStart, focusPause, logFocus, saveRun
} from './views/tools.js';
import {
  smartySend, startPractice, loadConvs, saveConvs, smartyAi,
  skillsList, saveSkills, smComposerExtras, addAttachments, readSkillForm, sendChat
} from './views/smarty.js';
import { codeState, saveCode, loadProblem, runCode, codeAsk, codeRemember, runnerCfg } from './views/code.js';
import {
  reportNow, autoReport, reportRepo, updPrefs, runUpdateCheck,
  cloudDo, packPass, devSeed, devUnseed
} from './views/more.js';

function setZoom(z) {
  state.zoom = Math.round(Math.min(2, Math.max(0.3, z)) * 100) / 100;
  saveView();
  render();
}

export async function importFiles(files) {
  const errors = [];
  let last = null;
  for (const file of files) {
    try { const d = await parseFile(file); await saveDocument(d); if (d.bytes) await saveBlob('pdf:' + d.id, d.bytes).catch(() => {}); last = d; }
    catch (err) { errors.push(`${file.name}: ${err.message}`); }
  }
  if (last) { selectDoc(last.id); state.studyTab = 'map'; }
  state.docs = await getDocuments();
  state.error = errors.join('\n');
  state.notice = !last ? '' : files.length - errors.length > 1 ? `Imported ${files.length - errors.length} documents. Showing ${docTitle(last)}.` : `Imported ${docTitle(last)}. Select a section to start studying.`;
  if (last) go('study', { keep: true }); else render();
  const { updateStorage } = await import('./context.js');
  updateStorage();
}

export async function restoreBackup(file) {
  if (!file) return;
  let data; try { data = JSON.parse(await file.text()); } catch { throw Error('That file is not a Prvlar backup.'); }
  if (data && data.encrypted === 'AES-GCM') {
    const pass = prompt('This backup is encrypted. Enter its passphrase:'); if (!pass) return;
    try { data = await decryptJSON(data, pass); } catch { throw Error('Wrong passphrase, or the backup is damaged.'); }
  }
  await importAll(data);
  state.notes = readJSON('prvlar-notes', {}); state.visited = readJSON('prvlar-visited', {});
  loadPrefs(); applyTheme(); applyReading();
  state.notice = 'Backup restored.'; await refresh();
  rescheduleReminders().catch(() => {});
}

export const actions = {
  // 0.10.0 Guide Mode launcher actions
  guideStart() {
    const goal = (document.getElementById('guide-goal')?.value || state.guideDraft || '').trim();
    if (!goal) return toast('Tell Smarty what you want to do on screen.', 'warn');
    state.guideDraft = '';
    state.smEv = null;
    render();
    return ui.guide?.start(goal, state.guideMode === 'auto' ? 'auto' : 'guide');
  },
  guideStop() { ui.guide?.stop(); },
  guideConfirm() { ui.guide?.confirmHitl(); },
  guideCancel() { if (ui.guide) { ui.guide.state.pendingHitl = null; renderGuideLayer(); } },

  // 0.10.0 Study Notes actions
  noteNew: () => createNewStudyNote('text'),
  noteNewHw: () => createNewStudyNote('handwriting'),
  noteScan: () => triggerScanNotes(),
  noteBackToList() { state.noteId = null; render(); },
  noteDeleteCur() { const id = state.noteId; if (id) return removeStudyNote(id); },
  async noteTogglePin() {
    const note = getActiveNote();
    if (!note) return;
    note.pinned = !note.pinned;
    await persistNoteNow(note);
    render();
  },
  async noteAddText() {
    const note = getActiveNote();
    if (!note) return;
    note.blocks = [...(note.blocks || []), createTextBlock('')];
    await persistNoteNow(note);
    render();
  },
  async noteAddHw() {
    const note = getActiveNote();
    if (!note) return;
    note.blocks = [...(note.blocks || []), createHandwritingBlock({ canvasHeight: 360, paper: 'ruled' })];
    await persistNoteNow(note);
    render();
  },
  scanTextClose() { state.scanTextModal = null; render(); },
  scanTextCopy() {
    const txt = state.scanTextModal?.text || '';
    if (!txt) return;
    navigator.clipboard?.writeText(txt).then(() => toast('Extracted text copied.')).catch(() => toast('Could not copy text.', 'warn'));
  },
  scanCamStart: () => startWebCamera(),
  scanCamStop() { stopCameraStream(); if (state.scanCamModal) state.scanCamModal.streaming = false; render(); },
  scanCamCapture: () => captureWebCameraFrame(),
  scanCamClose: () => closeScanCamModal(),
  scanCamSave: () => processScanCamModal(),

  ageConfirm() {
    if (!document.getElementById('age-ok')?.checked) { state.ageAsk.err = 'Tick “I’m 18 or older” to continue, or keep using the offline features.'; render(); return; }
    const fn = state.ageAsk?.onConfirm;
    confirmAdult(); state.ageAsk = null; state.error = ''; state.notice = 'Thanks. Online features are available.'; render();
    if (typeof fn === 'function') run(fn);
  },
  ageCancel() { if (/^Confirm your age to /.test(state.error)) state.error = ''; state.ageAsk = null; render(); },
  ageRecheck() { if (isAdult()) { clearAdult(); state.notice = 'Confirmation withdrawn. Online features are off until you confirm again.'; render(); return; } state.ageAsk = { what: 'use online features' }; render(); },
  aiRepCancel() { state.aiRep = null; render(); },
  aiRepSend() {
    const cat = document.querySelector('input[name=airep-cat]:checked')?.value, note = document.getElementById('airep-note')?.value || '';
    const rep = addReport(makeReport({ category: cat, note, ...state.aiRep, version: VERSION })); state.aiRep = null; repEnqueue(rep.id);
    state.notice = 'Sending your report…'; render();
    ui.repRetry().then(r => { state.notice = !r.left ? 'Report sent. Thank you.' : !reportsConfigured() ? 'Report saved on this device. Sending to the developer is not switched on in this build yet; it will be sent automatically once it is.' : navigator.onLine === false ? 'Report saved. It will be sent when you are back online.' : 'Report saved. Sending failed for now; it will be retried automatically.'; render(); }).catch(() => {});
  },
  async relApprove() {
    if (!state.owner) throw Error('Only the owner can approve a release.');
    if (!confirm(`Approve Prvlar ${VERSION} (build ${BUILD_ID}) for release to everyone?`)) return;
    const at = new Date().toISOString(); const r = await ui.repSend('approveRelease', { version: VERSION, buildId: BUILD_ID, timestamp: at }, true);
    if (r.status !== 200) throw Error(r.body?.error?.message || 'Approval was not recorded (' + r.status + '). Check that you are signed in.');
    state.relApproved = { version: VERSION, buildId: BUILD_ID, at }; toast('Release approved', 'ok'); render();
  },
  async devRepFetch() { if (!state.owner) throw Error('Only the owner can load all reports.'); state.busy = 'Loading reports'; render(); try { state.serverReports = await fetchOwnerReports(ui.repSend); } finally { state.busy = ''; } render(); },
  devRepExport() { return saveTextFile('prvlar-ai-reports-' + today() + '.json', exportReports()); },
  async findPrereqs() {
    const doc = curDoc(); if (!doc) return; const ai = requireAi('find prerequisites'); if (!ai) return;
    const { nodes } = conceptNodes(outline(doc)); if (nodes.length < 2) throw Error('This document has too few topics to link.');
    state.notice = 'Smarty is linking the concepts…'; render();
    const r = await smartyJson(ai, PREREQ_PROMPT(nodes.slice(0, 120).map(n => n.title)));
    const edges = acceptPrereqs(nodes, r?.links);
    if (!edges.length) throw Error('Smarty did not suggest usable prerequisites. Document order is still used.');
    doc.prereqs = edges; await saveDocument(doc); state.docs = await getDocuments();
    state.notice = `Smarty linked ${plural(edges.length, 'prerequisite')} (loops removed).`; render();
  },
  async resetPrereqs() { const doc = curDoc(); if (!doc) return; doc.prereqs = []; await saveDocument(doc); state.docs = await getDocuments(); render(); },
  drawerOpen() { state.drawer = true; state.drawerQ = ''; runtime.drawerJustOpened = true; if (!state.smConvs) loadConvs().then(() => { if (state.drawer) render(); }).catch(() => {}); render(); },
  drawerClose() { closeDrawer(); },
  drawerNewChat() { actions.smNew(); go('smarty'); },
  smEvOpen() { state.smEv = { ctx: readScreen(), busy: '', result: null, draft: '' }; render(); setTimeout(() => document.getElementById('smevq')?.focus(), 30); },
  smEvClose() { state.smEv = null; render(); },
  async smMic() {
    if (state.voice) { state.voice.stop(); return; }
    if (recognitionSupported()) {
      const h = voiceListen({ onText: (fin, interim) => { const el = document.getElementById('smartyq'); if (el) el.value = (fin + ' ' + interim).trim(); state.smartyDraft = (fin + ' ' + interim).trim(); } });
      state.voice = h; render();
      try { const text = await h.done; state.smartyDraft = text; } finally { state.voice = null; render(); }
      if (state.smartyDraft.trim()) return smartySend(state.smartyDraft);
      return;
    }
    if (!recordingSupported()) throw Error('Voice input is not available on this device.');
    const h = await voiceRecord(); state.voice = h; state.notice = 'Recording… tap the microphone again to send.'; render();
    let audio; try { audio = await h.done; } finally { state.voice = null; }
    state.smAtt = [...(state.smAtt || []), { id: uuid(), name: 'Voice message.wav', kind: 'audio', size: audio.length, audio, note: 'Voice message from the student.' }];
    return smartySend('Please answer my voice message (transcribe it first in one line).');
  },
  async studyPlanBuild() {
    const id = document.getElementById('sp-exam')?.value, ex = state.plans.find(p => p.id === id && p.kind === 'exam');
    if (!ex) throw Error('Add an exam with a date first (Planner › Exams).');
    const doc = ex.documentId && docById(ex.documentId);
    if (!doc) throw Error('Link a document to this exam so Smarty knows the topics.');
    let topics = (doc.sections || []).filter(n => n.depth <= 1 && n.title).map(n => ({ title: n.title, nodeId: n.id }));
    if (!topics.length) topics = (doc.sections || []).slice(0, 40).map(n => ({ title: n.title || n.ref || 'Section', nodeId: n.id }));
    const ai = aiAvailable() && aiAllowedQuiet() ? smartyAi() : null;
    if (ai) { try { const r = await smartyJson(ai, `An exam is on ${ex.date}. Rate how important each topic is for revision (1 = normal, 2 = important, 3 = very important). Topics: ${JSON.stringify(topics.map(t => t.title).slice(0, 80))}. Reply as JSON: {"weights":[numbers in the same order]}.`); (r?.weights || []).forEach((w, i) => { if (topics[i]) topics[i].weight = w; }); } catch { /* the plan works without weights */ } }
    const plan = buildStudyPlan({ examId: ex.id, examTitle: ex.title, examDate: ex.date, topics, today: today(), minutesPerDay: state.goals.dailyMinutes });
    const rec = state.plans.find(p => p.kind === 'studyplan' && p.examId === ex.id) || { id: uuid(), kind: 'studyplan', examId: ex.id, created: Date.now() };
    Object.assign(rec, { title: 'Study plan: ' + ex.title, date: ex.date, plan }); await savePlan(rec);
    state.plans = [...state.plans.filter(p => p.id !== rec.id), rec]; state.spSel = rec.id;
    state.notice = `Smarty planned ${plural(plan.days.length, 'day')} until ${ex.title}.`; render();
  },
  async studyPlanDelete(el) { await deletePlan(el.dataset.id); state.plans = state.plans.filter(p => p.id !== el.dataset.id); render(); },
  async fetchModels() {
    state.busy = 'models'; render();
    try { state.models = await fetchModels(state.ai.url.trim() || preset().url, state.key.trim()); if (!state.models.length) state.notice = 'The server returned no models. Keep “auto”.'; }
    finally { state.busy = ''; }
    render();
  },
  async glassDefault() { state.glassBg = ''; await setSetting('glass-bg', ''); applyGlassBg(); render(); },
  async glassNone() { state.glassBg = 'none'; await setSetting('glass-bg', 'none'); applyGlassBg(); render(); },
  cloudGrant: () => cloudDo(async () => { await grantDrive(); await refreshOwner({ afterSignIn: true }); const s = await syncNow({ interactive: true }); if (!s.error) toast('Drive access allowed. Synced.', 'ok'); }),
  cloudSignIn() { requireAdult('sign in with Google', () => actions.cloudSignIn()); return cloudDo(async () => { await signIn(); await refreshOwner({ afterSignIn: true }); startAutoSync(); const s = await syncNow({ interactive: true }); if (!s.error) toast('Signed in. Your data is synced to your Google Drive.', 'ok'); }); },
  cloudSync: () => cloudDo(async () => { const s = await syncNow({ interactive: true }); if (s.error) toast(s.error, 'warn'); else { await reloadAll(); toast('Synced.', 'ok'); } }),
  cloudSignOut() { if (!confirm('Sign out of Google? Your data stays on this device and in your Drive.')) return; signOut(); state.role = null; writeJSON('prvlar-entry', afterSignOut().entry); state.owner = false; ui.ownerPack?.remove().finally(() => { state.packStatus = ui.ownerPack.status(); render(); }); render(); },
  devClearLogs() { logs.clear(); render(); }, devClearCrashes() { clearCrashes(); render(); },
  async devCount() { state.devCounts = await Promise.all(db.tables.map(async t => [t.name, await t.count()])); render(); },
  devExport() { const b = new Blob([JSON.stringify(maskSecrets(state.devRowsAll || []), null, 2)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `prvlar-${state.devTable}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); },
  devSeed: () => devSeed(), devUnseed: () => devUnseed(),
  async devAddRole() { if (!state.owner) return toast('Only the owner can manage roles.', 'warn'); const v = document.getElementById('dev-role-email')?.value || '', r = document.getElementById('dev-role')?.value; try { await addRole(v, r); toast(`${ROLES[r]} added (stored as a hash).`, 'ok'); } catch (e) { toast(e.message, 'warn'); } render(); },
  async devCopyRoles() { if (!state.owner) return; const t = JSON.stringify(roleList(), null, 1); try { await navigator.clipboard.writeText(t); toast('roles.json copied.', 'ok'); } catch { prompt('Copy roles.json', t); } },
  async devAddOwner() { if (!state.owner) return toast('Only the owner can manage owners.', 'warn'); const v = document.getElementById('dev-owner')?.value || ''; try { await addOwner(v); toast('Owner added (stored as a hash).', 'ok'); } catch (e) { toast(e.message, 'warn'); } render(); },
  async wipeAll() {
    if (!confirm('Delete ALL Prvlar data on this device (documents, notes, flashcards, tests, planner, progress, chats, settings, keys and reports)? This cannot be undone. Make a backup first if you want to keep anything.')) return;
    if (!confirm('Are you sure? Everything on this device will be deleted.')) return;
    await wipeDevice(); location.hash = ''; location.reload();
  },
  cloudDelete: () => { if (!confirm('Delete everything Prvlar stored in your Google Drive, turn off sync and sign out (Google access is revoked)? Your study data on this device is kept; AI answer reports and crash logs on this device are deleted (reports already sent to the developer stay with the developer; ask by email to have them removed).')) return; cloudDo(async () => { const n = await deleteCloudData(); deleteAllReports(); setCrashEnabled(false); localStorage.removeItem('prvlar-report-log'); await refreshOwner().catch(() => {}); toast(`Deleted ${n} file${n === 1 ? '' : 's'} from your Drive. Sync is off and you are signed out.`, 'ok'); }); },
  cloudPass() { const v = prompt('Sync passphrase (at least 8 characters). Use the same one on every device.'); if (v == null) return; if (v.length < 8) return toast('Use at least 8 characters.', 'warn'); setPassphrase(v); render(); },
  musicPlay() { musicPlay(); }, musicPause() { musicPause(); },
  spLogin() { spotifyLoginStub(); },
  pbAdd() { state.pb.sections.push({ ...BLANK_SECTION, name: `Section ${String.fromCharCode(65 + state.pb.sections.length)}` }); render(); },
  pbDel(el) { state.pb.sections.splice(Number(el.dataset.i), 1); render(); },
  async pbSave() { try { const p = profileFromPattern(state.pb, state.pb.id); await saveProfileAndUse(p); state.pb = null; toast(`Saved “${p.name}”. Tests now follow it.`, 'ok'); go('test'); } catch (e) { toast(e.message, 'error'); } },
  async packUnlock() { const pass = packPass(); state.busy = 'pack'; try { const r = await ui.syncOwnerPack({ passphrase: pass || undefined, interactive: true, preferRemote: true }); toast(r.ok ? 'Owner pack active.' : r.error || ui.ownerPack.status().error || 'Owner pack not active.', r.ok ? 'ok' : 'error'); } finally { state.busy = ''; } },
  async packRemove() { await ui.ownerPack.remove(); state.packStatus = ui.ownerPack.status(); toast('Owner pack removed from this device. It stays in your Drive.'); },
  timeUpNow() { clearTimeout(state.timeUpT); state.timeUp = 0; submit().catch(fail); },
  testPause() { if (!canPause(state.examMeta?.timing)) return; const p = state.pauses || (state.pauses = []), open = p.find(x => x.to == null); if (open) open.to = Date.now(); else p.push({ from: Date.now() }); saveDraft(); render(); },
  codeRun: () => runCode(), codePlan: () => codeAsk('plan'), codeTests: () => codeAsk('tests'), codeReview: () => codeAsk('review'),
  codeExplain: () => codeAsk('explain'), codeLesson: () => codeAsk('lesson'), codeInterview: () => codeAsk('interview'), codeRemember: () => codeRemember(),
  codeHint() { const c = codeState(); if (!c.review) return; const n = c.hint ? nextHint(c.hint) : 'nudge'; if (n === 'solution' && !confirm('Show the full solution? Try the pseudo-code first if you can.')) return; c.hint = n; c.hintsUsed += 1; render(); },
  codeNext() { const c = codeState(); loadProblem(suggestProblemLazy(tutorWeak(state.learner || emptyProfile()).map(t => t.name), c.done || [])); render(); },
  codeReset() { const c = codeState(); c.src = starter(c.problem, c.lang); saveCode(); render(); },
  codeExercise() { const c = codeState(), x = c.lesson?.exercise; if (!x) return; loadProblem({ id: 'lesson-' + Date.now(), topic: c.concept || 'Recursion', level: 'easy', title: String(x.title || 'Exercise'), text: String(x.text || ''), fn: String(x.fn), params: (x.params || []).map(String), tests: (x.tests || []).filter(t => Array.isArray(t?.args)).map(t => [t.args, t.expected]) }); c.mode = 'solve'; render(); },
  gateSignIn() { requireAdult('sign in with Google', () => actions.gateSignIn()); return cloudDo(async () => { await signIn(); const a = afterSignIn(); writeJSON('prvlar-entry', a.entry); writeJSON('prvlar-onboarded', a.onboarded); const n = account()?.name; if (n && !readJSON('prvlar-name', '')) writeJSON('prvlar-name', String(n).split(' ')[0].slice(0, 40)); await refreshOwner({ afterSignIn: true }); startAutoSync(); render(); syncNow({ interactive: true }).catch(() => {}); }); },
  gateGuest() { writeJSON('prvlar-entry', afterGuest().entry); render(); },
  async devErrLoad() {
    const e = state.devErr = {}; state.busy = 'deverr'; render();
    try {
      await Promise.all([
        runtime.REPORT_CSV ? fetch(runtime.REPORT_CSV).then(r => { if (!r.ok) throw Error(`Sheet answered ${r.status}`); return r.text(); }).then(t => { e.sheet = parseCsv(t); }).catch(x => { e.sheetErr = x.message || 'Could not read the Sheet.'; }) : null,
        reportRepo() ? fetch(`https://api.github.com/repos/${reportRepo()}/issues?labels=user-report&state=all&per_page=30`, { headers: { Accept: 'application/vnd.github+json' } }).then(r => { if (!r.ok) throw Error(`GitHub answered ${r.status}`); return r.json(); }).then(j => { e.gh = j.filter(i => !i.pull_request); }).catch(x => { e.ghErr = x.message; }) : null
      ]);
    } finally { state.busy = ''; render(); }
  },
  reportFromToast() { const msg = state.error; state.error = ''; state.reportForm = { text: '', diag: true, shot: '', error: { message: msg } }; state.reportSent = ''; state.reportSentTone = ''; go('report'); },
  async rpSend() {
    requireAdult('send a problem report');
    const rep = reportNow();
    if (!allowReport(localStorage, rep)) return toast('You’ve sent a few reports already. Please try again in an hour.', 'warn');
    const entry = repEnqueueProblem(rep);
    state.reportSentTone = 'ok';
    state.reportSent = 'Sending your report…'; render();
    const res = await ui.repRetry().catch(() => ({ sent: 0, left: 1 }));
    if (repWasSent(entry.id)) {
      state.reportSentTone = 'ok';
      state.reportSent = 'Thanks! Your report was sent to the developer.';
      state.reportForm = { text: '', diag: true, shot: '' };
    } else if (!res.left) {
      state.reportSentTone = 'warn';
      state.reportSent = 'Could not deliver this report automatically. Your text was kept — tap “Email developer”, “Open GitHub issue”, or “Copy report” to send it.';
    } else if (!reportsConfigured()) {
      state.reportSentTone = 'warn';
      state.reportSent = 'Report saved on this device (direct delivery is not active yet). Tap “Email developer” or “Open GitHub issue” to send it right now.';
    } else if (navigator.onLine === false) {
      state.reportSentTone = 'warn';
      state.reportSent = 'Saved offline on this device. It will be sent automatically when you are back online.';
    } else {
      state.reportSentTone = 'warn';
      state.reportSent = 'Saved on this device, but sending failed for now. We will retry automatically — or use “Email developer” / “Open GitHub issue”.';
    }
    render();
  },
  rpIssue() { const rep = reportNow(); openExternal(issueUrl(reportRepo(), rep)); state.reportSentTone = 'ok'; state.reportSent = rep.screenshot ? 'GitHub opened. Drag your screenshot into the issue before submitting.' : 'GitHub opened in a new tab. Submit the issue there.'; render(); },
  rpMail() { openExternal(mailtoUrl(runtime.REPORT_EMAIL || PUBLIC_REPORT_EMAIL, reportNow())); },
  async rpShare() { const r = await shareText('Prvlar problem report', reportText(reportNow())); if (r === 'copied') toast('Report copied. Paste it wherever you like.'); },
  async rpCopy() { const t = reportText(reportNow()); try { await navigator.clipboard.writeText(t); toast('Report copied. Paste it wherever you like.'); } catch { if (navigator.share) navigator.share({ title: 'Prvlar problem report', text: t }).catch(() => {}); } },
  rpShotRm() { state.reportForm.shot = ''; render(); },
  smPlus() { state.smPlus = !state.smPlus; state.smPickSkill = false; render(); },
  smUseSkill() { state.smPickSkill = !state.smPickSkill; render(); },
  smSkillClear() { state.smSkill = null; render(); },
  smWeb() { state.smWeb = !state.smWeb; writeJSON('prvlar-smweb', state.smWeb); render(); },
  skillNew() { state.skillEdit = {}; state.smartyTab = 'skills'; state.smPlus = false; go('smarty'); },
  skillCancel() { state.skillEdit = null; render(); },
  skillSave() { try { const sk = normalizeSkill(readSkillForm(state.skillEdit || {})); saveSkills(upsertSkill(skillsList(), sk)); state.skillEdit = null; toast(`Skill saved. Use it with /${skillsList().find(x => x.id === sk.id)?.name || sk.name}.`, 'ok'); } catch (e) { toast(e.message, 'warn'); } render(); },
  async skillDraft() {
    const req = document.getElementById('sk-ask')?.value.trim(); if (!req) return toast('Describe the skill first.', 'warn'); const ai = requireAi('draft a skill'); if (!ai) return;
    state.busy = 'skill'; render(); try { const o = await draftSkill(req, ai); state.skillEdit = { ...(state.skillEdit || {}), title: o.title || '', when: o.when || '', steps: Array.isArray(o.steps) ? o.steps : [], format: o.format || '' }; } finally { state.busy = ''; render(); }
  },
  obNext() { state.onStep = (state.onStep || 0) + 1; render(); },
  obBack() { state.onStep = Math.max(0, (state.onStep || 0) - 1); render(); },
  obDone() { writeJSON('prvlar-onboarded', true); render(); },
  obKey() { writeJSON('prvlar-onboarded', true); go('settings'); setTimeout(() => document.getElementById('apikey')?.focus(), 80); },
  smNext() { const p = state.practice; if (!p) return; if ((p.at || 0) + 1 < p.items.length) p.at = (p.at || 0) + 1; else finishPracticeLazy(); render(); window.scrollTo(0, 0); },
  smDrawer() { state.smDrawer = !state.smDrawer; render(); },
  smNew() { saveConvs(); state.smConv = null; state.smartyChat = []; state.smDrawer = false; state.smartyTab = 'chat'; render(); },
  smartySend() { return smartySend(document.getElementById('smartyq')?.value || ''); },
  smartyPractice() { return startPractice(); },
  smartyNewPractice() { state.practice = null; return startPractice(); },
  async smartyReset() { if (!confirm('Reset Smarty’s profile and study history?')) return; state.learner = emptyProfile(); state.traces = []; await setSetting('learner-profile', state.learner); await clearTraces(); render(); },
  dismiss() { state.error = ''; state.notice = ''; render(); },
  back() { goBack(); },
  toggleMenu() { state.menu = !state.menu; render(); },
  toggleTheme() { state.theme = isDark() ? 'light' : 'dark'; writeJSON('prvlar-theme', state.theme); applyTheme(); render(); },
  toggleKey() { state.showKey = !state.showKey; render(); document.getElementById('apikey')?.focus(); },
  toggleReview() { state.showReview = !state.showReview; render(); if (state.showReview) document.getElementById('review')?.scrollIntoView({ block: 'start' }); },
  openExplain() {
    const doc = current(); if (!doc) return go('library');
    const nodes = outline(doc), sel = nodes.find(n => n.id === state.selected && n.id !== 'root' && n.text), first = nodes.find(n => n.id !== 'root' && n.text);
    if (sel || first) openSection((sel || first).id, 'explain'); else go('study');
  },
  showOnMap() { state.studyTab = 'map'; go('study'); },
  hideNudge() { state.nudgeHidden[state.doc] = true; writeJSON('prvlar-nudge', state.nudgeHidden); render(); },
  async remapAI() {
    const doc = current(); if (!doc || state.busy) return;
    state.menu = false;
    const ai = requireAi('organise the map');
    const source = { ...doc, sections: doc.originalSections || doc.sections };
    const kb = Math.max(1, Math.round(organiseSize(source) / 1000));
    if (!confirm(`Send the beginning of each paragraph of “${docTitle(doc)}” (about ${kb} KB of text) to ${aiName() || 'Smarty'} to organise the map into topics?\n\nYour document's text is not changed, and you can switch back with ⋯ › Use the original headings.`)) return render();
    if (state.view !== 'study') go('study');
    state.busy = 'remap'; render();
    let sections;
    try { sections = await organiseMap(source, ai); } finally { state.busy = ''; }
    if (!(await setStructure(doc, sections, { originalSections: source.sections, mapBy: 'ai' }))) return render();
    const nodes = chartNodes(outline({ ...doc, sections })), chapters = nodes.filter(n => n.depth === 1).length, parts = nodes.filter(n => n.depth > 1).length;
    state.notice = `Map organised by AI: ${plural(chapters, 'chapter')}${parts ? ' and ' + plural(parts, 'section') : ''}. To undo, use ⋯ › Use the original headings.`;
    render(); window.scrollTo(0, 0);
  },
  async restoreMap() {
    const doc = current(); if (!doc?.originalSections || state.busy) return;
    const { originalSections, mapBy, ...rest } = doc;
    if (!(await setStructure(rest, originalSections))) return render();
    state.notice = 'Back to the document’s original headings.';
    render(); window.scrollTo(0, 0);
  },
  addNote() { if (state.selected && state.selected !== 'root' && outline(current()).some(n => n.id === state.selected)) openSection(state.selected, 'notes'); else { state.studyTab = 'notes'; render(); } },
  zoomIn() { setZoom(state.zoom + 0.15); },
  zoomOut() { setZoom(state.zoom - 0.15); },
  zoomReset() { setZoom(1); },
  zoomFit() {
    const doc = current(), wrap = document.querySelector('#chartwrap');
    if (!doc || !wrap) return;
    const { width } = flowchartSVG(chartNodes(outline(doc)), mapOpts());
    setZoom((wrap.clientWidth - 16) / width);
  },
  flipLayout() { state.layout = direction() === 'vertical' ? 'horizontal' : 'vertical'; saveView(); render(); },
  expandAll() { state.collapsed = new Set(); render(); },
  foldAll() { const nodes = chartNodes(outline(current())), kids = childrenMap(nodes); state.collapsed = new Set(nodes.filter(n => n.depth >= 1 && kids.get(n.id).length).map(n => n.id)); render(); },
  async generate() {
    const doc = current(); if (!doc || state.busy) return;
    const ai = requireAi('generate a test');
    const info = contextInfo(doc);
    if (!confirm('Send your document’s text to the AI to write your test? Your written answers will also be sent for marking when you submit.' + (info.truncated ? '\n\nThis document is long, so a sample from every section is sent.' : ''))) return;
    state.busy = 'generate'; render();
    try {
      const prof = pickedProfile(), pk = pick(); let planMin = 0;
      if (prof) {
        const plan = buildPlan(prof, pk.level, pk.size); planMin = plan.minutes || 0;
        plan.focus = tutorWeak(state.learner).map(t => t.name);
        plan.figures = prof.meta?.figures || [];
        state.questions = attachFigures(await generatePlanExam(doc, ai, plan), plan.figures, doc);
        state.examMeta = { profileId: prof.id, profileName: prof.name, level: pk.level, levelName: plan.levelName, minutes: plan.minutes, mix: plan.mix };
      } else { state.questions = attachFigures(await generateExam(doc, ai), [], doc); state.examMeta = {}; }
      state.examMeta.timing = normalizeTiming(state.timing); state.examMeta.minutes = resolveMinutes(state.timing, { questions: state.questions, paperMinutes: planMin });
      Object.assign(state, { answers: {}, flags: new Set(), qIndex: 0, startedAt: Date.now(), result: null, review: null, aiConsent: aiAllowedQuiet(), autoFailed: false, pauses: [], qTimes: {}, warned: [], lastTick: Date.now(), timeUp: 0 });
      saveDraft();
    } finally { state.busy = ''; }
    render(); window.scrollTo(0, 0);
  },
  nextQ() { gotoQ(state.qIndex + 1); },
  prevQ() { gotoQ(state.qIndex - 1); },
  openGrid() { state.showGrid = true; render(); },
  closeGrid() { state.showGrid = false; render(); },
  async submit() {
    if (aiAvailable() && !state.aiConsent) state.aiConsent = confirm('Send your written answers and parts of your document to the AI for marking? Choose Cancel to mark them yourself.');
    const left = state.questions.length - state.questions.filter(answered).length;
    if (confirm(left ? `Submit now? ${plural(left, 'question')} unanswered will score zero.` : 'Submit your test?')) await submit();
  },
  async adjust() {
    const r = shown(); if (!r) return;
    const edits = [];
    for (const el of document.querySelectorAll('[data-adjust]')) {
      const q = r.questions.find(x => x.id === el.dataset.adjust), g = r.grades.find(x => x.id === el.dataset.adjust), n = Number(el.value);
      if (!q || !g) continue;
      const max = Number(q.marks) || 0;
      if (!Number.isInteger(n) || n < 0 || n > max) { el.focus?.(); throw Error(`Marks must be a whole number from 0 to ${max}.`); }
      edits.push([g, n]);
    }
    for (const [g, n] of edits) if (g.awarded !== n || g.method === 'self assessment pending') { g.awarded = n; g.method = 'manual review'; }
    r.earned = r.grades.reduce((s, g) => s + (Number(g.awarded) || 0), 0);
    r.percent = r.total ? Math.max(0, Math.round(100 * r.earned / r.total)) : 0;
    r.provisional = r.grades.some(g => g.method === 'self assessment pending');
    await saveAttempt(r);
    const made = await mistakeCards(r).catch(() => 0);
    state.attempts = await getAttempts();
    state.notice = 'Marks saved.' + (made ? ` ${plural(made, 'flashcard')} made from wrong answers.` : ''); render(); window.scrollTo(0, 0);
  },
  reset() { Object.assign(state, { examMeta: null, questions: null, answers: {}, flags: new Set(), qIndex: 0, result: null, review: null, showReview: false }); render(); window.scrollTo(0, 0); },
  async newTest() { const doc = state.docs.find(d => d.id === shown()?.documentId); if (doc) selectDoc(doc.id); actions.reset(); if (state.view !== 'test') go('test'); await actions.generate(); },
  async shareResult() {
    const a = shown(); if (!a) return;
    const how = await shareText('Prvlar result', `I scored ${a.percent}% (${a.earned}/${a.total} marks) on “${attemptTitleSimple(a)}” in Prvlar.`);
    if (how === 'copied') { state.notice = 'Result copied to the clipboard.'; render(); }
  },
  async explainSel() { const s = readSelection() || state.sel; selButton().hidden = true; if (!s?.text) return toast('Select some text first (long-press on a phone), then tap Smarty explains.', 'warn'); return runSelExplain({ text: s.text, before: s.before, after: s.after }); },
  selExpClose() { state.selExp = null; render(); },
  async explain() {
    const doc = current(), node = outline(doc).find(n => n.id === state.selected);
    if (!node?.text || state.busy) return;
    const s = state.sel?.text && node.text.includes(state.sel.text.slice(0, 40)) ? state.sel : null;
    if (s) return runSelExplain({ text: s.text, before: s.before, after: s.after });
    if (!confirm('Tip: select a passage (long-press on a phone) and tap “Smarty explains” to explain just that part.\n\nExplain this whole page instead?')) return;
    const ai = requireAi('get explanations');
    if (!confirm('Send this section’s text to the AI for a plain-language explanation?')) return;
    state.busy = 'explain'; render();
    try {
      const text = await explainSection(node.title, node.text, ai);
      const k = explainKey(doc.id, node.id);
      state.explain[k] = text; await setSetting(k, text);
    } finally { state.busy = ''; }
    render();
  },
  askSend() { const el = document.getElementById('askq'); const q = el?.value || ''; return sendAsk(q); },
  chatSend() { const el = document.getElementById('chatq'); const q = el?.value || ''; return sendChat(q); },
  clearAsk() { const k = askKey(state.doc, state.selected); state.asks[k] = []; setSetting(k, []).catch(() => {}); render(); },
  clearChat() { if (!confirm('Clear this conversation?')) return; state.chats[state.doc] = []; setSetting('chat::' + state.doc, []).catch(() => {}); render(); },
  ...examActions,
  ...papersActions,
  checkUpdate() { return runUpdateCheck(true); },
  toggleNotices() { state.notices = !state.notices; render(); },
  showUpdate() { state.update.dialog = true; render(); },
  closeUpdate() { if (state.update.busy === 'download') return; state.update.dialog = false; state.update.error = ''; render(); },
  async doUpdate() {
    const u = state.update, r = u.release; if (!r || u.busy) return;
    if (isNative() && platform() === 'android' && r.apk) {
      u.busy = 'download'; u.progress = 0; u.error = ''; render();
      try {
        let last = 0;
        const ok = await downloadAndInstallApk(r.apk.url, r.apk.name, pc => { u.progress = pc; if (pc - last >= 5) { last = pc; render(); } });
        u.busy = ''; if (ok) { u.dialog = false; state.notice = 'Follow Android\'s prompt to install the update.'; return render(); }
      } catch (e) { u.busy = ''; u.error = 'In-app download failed, opening it in your browser instead.'; render(); }
      return openExternal(r.apk.url);
    }
    u.dialog = false; render();
    openExternal(r.page || RELEASES_PAGE);
  },
  async khTest() {
    const k = (document.getElementById('kh-key')?.value || '').trim(); if (!k) { state.khRes = { ok: false, text: 'Paste your key first.' }; return render(); }
    state.busy = 'kh'; state.khRes = null; render();
    try { const r = await testConnection(k); state.key = k; state.freeLimit = false; state.ai = { ...state.ai, mode: 'cloud' }; writeJSON('prvlar-ai', state.ai); saveKey(); state.khRes = null; toast(`Key works: ${providerFor(k).name} connected in ${(r.ms / 1000).toFixed(1)} s. Smarty is ready.`, 'ok'); }
    catch (e) { state.khRes = { ok: false, text: e?.message || String(e) }; } finally { state.busy = ''; render(); }
  },
  async testConn() {
    if (state.busy) return;
    state.busy = 'conn'; state.conn = null; render();
    try {
      const r = await testConnection(usingServer() ? aiConfig() : requireAi('test the connection'));
      state.conn = { ok: true, text: `Successfully connected to ${describeAI(aiConfig())} in ${(r.ms / 1000).toFixed(1)} s.` };
    } catch (e) {
      state.conn = { ok: false, text: e?.message || String(e) };
    } finally { state.busy = ''; }
    render();
  },
  fcFlip() { if (state.fc) { state.fc.flipped = true; render(); } },
  fcEnd() { state.fc = null; render(); window.scrollTo(0, 0); },
  async fcAdd() {
    const card = newCard({ documentId: document.getElementById('fc-doc')?.value || null, front: document.getElementById('fc-front')?.value, back: document.getElementById('fc-back')?.value });
    await addCards([card]); state.cardsOpen = card.documentId || '-'; state.notice = 'Card added. It shows up in your next review.'; render();
  },
  async fcAddHere() {
    const node = outline(current()).find(n => n.id === state.selected);
    const card = newCard({ documentId: state.doc, nodeId: node?.id || null, source: node?.source || '', front: document.getElementById('fc-front')?.value, back: document.getElementById('fc-back')?.value });
    await addCards([card]); state.notice = 'Card added.'; render();
  },
  async fcAI() {
    const doc = current(), node = outline(doc).find(n => n.id === state.selected);
    if (!node?.text || state.busy) return;
    const ai = requireAi('make flashcards');
    if (!confirm('Send this section’s text to the AI to write flashcards?')) return;
    state.busy = 'cards'; render();
    let made;
    try {
      const list = await makeFlashcards(node.title, node.text, ai);
      const have = new Set(state.cards.filter(c => c.documentId === doc.id).map(c => c.front.toLowerCase()));
      made = await addCards(list.filter(c => !have.has(c.front.toLowerCase())).map(c => newCard({ ...c, documentId: doc.id, nodeId: node.id, source: node.source, origin: 'ai' })));
    } finally { state.busy = ''; }
    state.notice = made ? `${plural(made, 'flashcard')} added for this section.` : 'No new cards: these are already in your deck.';
    render();
  },
  retryShow() { if (state.retry) { state.retry.text = document.getElementById('retry-text')?.value || ''; state.retry.shown = true; render(); } },
  retryClose() { state.retry = null; render(); },
  async planAdd(el) {
    const kind = el.dataset.kind, title = (document.getElementById('pl-title')?.value || '').trim(), date = document.getElementById('pl-date')?.value || '';
    if (!title) throw Error(kind === 'exam' ? 'Enter the name of the exam.' : 'Enter the task.');
    if (kind === 'exam' && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Error('Choose the exam date.');
    const plan = { id: uuid(), kind, title: title.slice(0, 160), date, time: kind === 'todo' ? (document.getElementById('pl-time')?.value || '') : '', documentId: kind === 'exam' ? (document.getElementById('pl-doc')?.value || null) : null, done: false, created: Date.now() };
    await savePlan(plan); state.plans = [...state.plans, plan];
    const ok = await rescheduleReminders().catch(() => false);
    state.notice = (kind === 'exam' ? `Exam added: ${countdownText(daysUntil(date)).toLowerCase()} to go.` : 'Task added.') + (ok || state.notifPerm === 'unsupported' ? '' : ' Allow notifications in Planner › Goals to get reminders.');
    render();
  },
  async allowExact() { state.exactPerm = await askExactAlarm(); await rescheduleReminders().catch(() => {}); render(); },
  async allowNotif() { state.notifPerm = await askPermission(); await rescheduleReminders().catch(() => {}); render(); },
  focusGo() { focusStart(); render(); },
  focusPause() { focusPause(); render(); },
  async focusSkip() {
    const r = state.focusRun;
    if (r.phase === 'focus') { const m = await logFocus(false); if (m) state.notice = `${fmtMin(m)} of focus logged.`; }
    const n = nextPhase(r.phase === 'idle' ? 'focus' : r.phase, r.cycle || 0, { longEvery: state.focusPrefs.longEvery });
    stopAmbient(); cancelFocusEndLazy();
    Object.assign(r, { phase: n.phase, cycle: n.cycle, running: false, left: null, endsAt: 0 }); saveRun(); render();
  },
  async focusStop() {
    const r = state.focusRun, m = r.phase === 'focus' ? await logFocus(false) : 0;
    stopAmbient(); cancelFocusEndLazy(); musicTimerStopLazy();
    state.focusRun = { phase: 'idle', cycle: 0, running: false, endsAt: 0, left: null, docId: r.docId }; saveRun();
    state.notice = m ? `Stopped. ${fmtMin(m)} of focus logged.` : 'Timer stopped.'; render();
  },
  async exportOutline() {
    const doc = current(); if (!doc) return; state.menu = false;
    const name = fileTitle(doc).replace(/[^\w\- ]+/g, '').trim().slice(0, 60) + ' - mind map.md';
    const how = await saveTextFile(name, mapMarkdown(doc), 'text/markdown');
    state.notice = how === 'cancelled' ? '' : `Mind map exported as ${name}. Open it in a mind-map app that imports Markdown (Markmap, XMind, Obsidian).`; render();
  },
  async exportBackupEnc() {
    const pass = prompt('Choose a passphrase for this backup (at least 12 characters). You need it to restore; it cannot be recovered.');
    if (pass === null) return; if (pass.length < 12) throw Error('Use a passphrase of at least 12 characters.');
    const name = 'prvlar-backup-' + dayKey() + '-encrypted.json';
    const how = await saveTextFile(name, JSON.stringify({ prvlarBackup: 1, ...(await encryptJSON(await exportAll(), pass)) }));
    if (how !== 'cancelled') { state.notice = `Encrypted backup saved: ${name}`; render(); }
  },
  async copyCrash() { await navigator.clipboard.writeText(crashText(crashReports())); state.notice = 'Crash reports copied. Paste them into a message if you want to share them.'; render(); },
  async exportBackup() {
    const name = 'prvlar-backup-' + dayKey() + '.json';
    const how = await saveTextFile(name, JSON.stringify(await exportAll()));
    if (how !== 'cancelled') { state.notice = how === 'shared' ? `Backup ready: ${name}. Choose where to save it.` : `Backup saved: ${name}`; render(); }
  }
};

import { spotifyLogin } from '../study/music.js';
import { cancelFocusEnd } from '../study/notify.js';
import { musicTimer } from '../study/music.js';
import { suggestProblem } from '../code/code.js';
import { finishPractice } from './views/smarty.js';
import { attemptTitle } from './context.js';
const spotifyLoginStub = () => spotifyLogin();
const cancelFocusEndLazy = () => cancelFocusEnd();
const musicTimerStopLazy = () => musicTimer('stop');
const suggestProblemLazy = (w, d) => suggestProblem(w, d);
const finishPracticeLazy = () => finishPractice();
const attemptTitleSimple = a => attemptTitle(a);

ui.actions = actions;

let searchTimer;
let notesSearchTimer;
let dragDepth = 0;

export function bindEvents() {
  app.addEventListener('click', e => {
    const b = e.target.closest('[data-action],[data-airep],[data-devrep],[data-drconv],[data-smev],[data-sptask],[data-spsel],[data-smattrm],[data-smskill],[data-skilledit],[data-skilldel],[data-devrmrole],[data-view],[data-open],[data-del],[data-toggle],[data-node],[data-docnode],[data-attempt],[data-q],[data-flag],[data-theme-set],[data-stab],[data-stab2],[data-ntab],[data-note-open],[data-note-del],[data-note-tag],[data-noteblock-del],[data-noteblock-up],[data-noteblock-down],[data-hw-copy-text],[data-scan-viewtext],[data-scan-export],[data-scan-zoom],[data-guide-launch-mode],[data-prompt],[data-review],[data-review-node],[data-grade],[data-deck],[data-delcard],[data-errf],[data-retry],[data-retry-pick],[data-retry-self],[data-errcard],[data-delplan],[data-ptab],[data-phase],[data-sound],[data-rec-test],[data-rec-topic],[data-speak],[data-speak-card],[data-font],[data-level],[data-lab],[data-useprof],[data-delprof],[data-delpaper],[data-upsem],[data-mesem],[data-meretry],[data-smtab],[data-smpick],[data-findimg],[data-zoom],[data-figpage],[data-fbup],[data-go],[data-smsuggest],[data-smconv],[data-smren],[data-smdel],[data-smact],[data-uisize],[data-cmode],[data-cstep],[data-cprob],[data-devtab],[data-devtable],[data-devrmowner],[data-tmode],[data-msrc],[data-spcur],[data-mqplay],[data-mqdel],[data-spapp]');
    if (!b || b.disabled) { if (state.menu && !e.target.closest('.menu-wrap')) { state.menu = false; render(); } return; }
    const d = b.dataset;
    if (state.drawer && !b.closest('.drawer') && !d.action) closeDrawer(false);
    // 0.10.0 Guide Mode launcher toggle
    if (d.guideLaunchMode) { state.guideMode = d.guideLaunchMode === 'auto' ? 'auto' : 'guide'; return render(); }
    // 0.10.0 Study Notes handlers
    if (d.ntab) { state.notesTab = d.ntab; state.noteId = null; return render(); }
    if (d.noteDel) { e.stopPropagation(); return run(() => removeStudyNote(d.noteDel)); }
    if (d.noteOpen) { state.noteId = d.noteOpen; state.notesTab = 'notes'; return render(); }
    if (d.noteTag) { state.notesTag = d.noteTag; return render(); }
    if (d.noteblockDel) return run(() => removeNoteBlock(d.noteblockDel));
    if (d.noteblockUp) return run(() => moveNoteBlock(d.noteblockUp, -1));
    if (d.noteblockDown) return run(() => moveNoteBlock(d.noteblockDown, 1));
    if (d.hwCopyText) return run(async () => {
      const note = getActiveNote();
      const blk = note?.blocks?.find(x => x.id === d.hwCopyText && x.type === 'handwriting');
      if (!blk?.recognizedText) return toast('Convert handwriting to text first.', 'warn');
      note.blocks = [...note.blocks, createTextBlock(blk.recognizedText)];
      await persistNoteNow(note);
      toast('Inserted recognized text as a text block.');
    });
    if (d.scanViewtext) {
      const note = getActiveNote();
      const blk = note?.blocks?.find(x => x.id === d.scanViewtext && x.type === 'scannedDoc');
      if (blk) { state.scanTextModal = { title: blk.title || 'Extracted text', text: blk.ocrText || '' }; render(); }
      return;
    }
    if (d.scanExport) {
      const [nId, bId] = d.scanExport.split(':');
      return run(() => exportScannedPdf(nId, bId));
    }
    if (d.scanZoom) return openScanZoom(d.scanZoom);

    if (d.drconv) { closeDrawer(false); return run(async () => { await loadConvs(); const c = state.smConvs.find(x => x.id === d.drconv); if (c) { saveConvs(); state.smConv = c.id; state.smartyChat = c.msgs; state.smartyTab = 'chat'; } go('smarty'); }); }
    if (d.smev) return run(() => smEvRun(d.smev));
    if (d.airep) {
      const [k, x, y] = d.airep.split(':');
      if (k === 'sm') { const th = state.smartyChat || [], m = th[+x]; if (!m) return; state.aiRep = { kind: 'smarty', answer: m.text, context: th[+x - 1]?.text || '' }; }
      else { const at = state.review || state.result; const q = at?.questions?.find(z => z.id === y), g = (at?.grades || []).find(z => z.id === y); if (!q) return; state.aiRep = { kind: 'assessment', answer: `Mark ${g?.awarded ?? '?'}/${q.marks}. ${g?.feedback || ''}`, context: q.prompt }; }
      return render();
    }
    if (d.devrep) return run(() => { const [id, st] = d.devrep.split(':'); if (!(state.owner || state.role === 'codev')) throw Error('Only the owner and co-developers can review reports.'); setRepStatus(id, st, state.owner ? 'owner' : 'co-developer'); render(); });
    if (d.sptask) return run(async () => { const rec = state.plans.find(p => p.id === d.spplan); if (!rec) return; rec.plan = toggleTask(rec.plan, d.sptask); await savePlan(rec); render(); });
    if (d.spsel) { state.spSel = d.spsel; return render(); }
    if (d.action) return run(() => actions[d.action](b));
    if (d.review !== undefined) return startReview(d.review || null);
    if (d.reviewNode) return startReview(state.doc, d.reviewNode);
    if (d.grade) return run(() => gradeCard(Number(d.grade)));
    if (d.deck) { state.cardsOpen = state.cardsOpen === d.deck ? null : d.deck; return render(); }
    if (d.delcard) return run(async () => { if (!confirm('Delete this flashcard?')) return; await deleteCard(d.delcard); state.cards = state.cards.filter(c => c.id !== d.delcard); render(); });
    if (d.errf) { state.errFilter = d.errf; state.retry = null; return render(); }
    if (d.retry) { state.retry = { key: d.retry }; return render(); }
    if (d.retryPick !== undefined) return run(async () => { const e = errorEntries(state.attempts).find(x => x.key === state.retry?.key); if (!e) return; state.retry.choice = Number(d.retryPick); await retryResult(e.key, state.retry.choice === e.question.correct); render(); });
    if (d.retrySelf !== undefined) return run(async () => { const k = state.retry?.key; if (!k) return; await retryResult(k, d.retrySelf === '1'); state.notice = d.retrySelf === '1' ? 'Marked as fixed. Well done!' : 'Kept on your retry list.'; state.retry = null; render(); });
    if (d.errcard) return run(async () => { const e = errorEntries(state.attempts).find(x => x.key === d.errcard); if (!e) return; const a = state.attempts.find(x => x.id === e.attemptId); const n = await addCards([cardFromQuestion(e.question, a, nodeForSource(docById(e.documentId), e.question.source)?.id || null)]); state.notice = n ? 'Flashcard made.' : 'That card already exists.'; render(); });
    if (d.delplan) return run(async () => { const p = state.plans.find(x => x.id === d.delplan); if (!p || !confirm(`Delete “${p.title}”?`)) return; await deletePlan(p.id); state.plans = state.plans.filter(x => x.id !== p.id); await rescheduleReminders().catch(() => {}); render(); });
    if (d.ptab) { state.planTab = d.ptab; if (d.ptab === 'goals') Promise.all([permission(), exactAlarm()]).then(([v, x]) => { state.notifPerm = v; state.exactPerm = x; if (state.view === 'planner') render(); }); return render(); }
    if (d.phase) { const r = state.focusRun; if (r.running) return; Object.assign(r, { phase: d.phase, left: null }); saveRun(); return render(); }
    if (d.sound) { state.focusPrefs.sound = d.sound; writeJSON('prvlar-focus', state.focusPrefs); if (d.sound === 'off') stopAmbient(); else if (state.focusRun.running && state.focusRun.phase === 'focus') playAmbient(d.sound, state.focusPrefs.volume); else { playAmbient(d.sound, state.focusPrefs.volume); setTimeout(() => { if (!(state.focusRun.running && state.focusRun.phase === 'focus')) stopAmbient(); }, 2500); } return render(); }
    if (d.recTest) { selectDoc(d.recTest); actions.reset(); return go('test'); }
    if (d.recTopic) { const [docId, topic] = d.recTopic.split('::'); const doc = docById(docId); if (!doc) return; selectDoc(docId); const n = nodeForTopic(doc, topic); if (n) return openSection(n.id); state.studyTab = 'map'; return go('study'); }
    if (d.speak) { const node = outline(current()).find(n => n.id === d.speak); if (node) return run(() => toggleSpeak(node.title + '. ' + withoutTitle(node.text, node.title), node.id)); return; }
    if (d.speakCard) { const c = state.cards.find(x => x.id === state.fc?.queue[state.fc.i]); if (c) return run(() => toggleSpeak(d.speakCard === 'back' ? c.back : c.front, 'card:' + c.id + d.speakCard)); return; }
    if (d.font) { state.reading.size = Math.round(Math.min(1.6, Math.max(0.8, state.reading.size + Number(d.font) * 0.1)) * 10) / 10; writeJSON('prvlar-reading', state.reading); applyReading(); return render(); }
    if (d.level !== undefined) { writeJSON('prvlar-exam-pick', { ...pick(), level: Number(d.level) }); return render(); }
    if (d.lab) { state.labTab = d.lab; if (state.view !== 'examlab') return go('examlab'); return render(); }
    if (d.useprof) { writeJSON('prvlar-exam-pick', { ...pick(), id: d.useprof, level: 0 }); return go('test'); }
    if (d.delprof) return run(async () => { const p = state.profiles.find(x => x.id === d.delprof); if (!p || !confirm(`Delete the exam profile “${p.name}”?`)) return; await deleteProfile(p.id); state.profiles = await getProfiles(); if (pick().id === p.id) writeJSON('prvlar-exam-pick', { ...pick(), id: 'standard' }); render(); });
    if (d.delpaper !== undefined) { state.lab.papers.splice(Number(d.delpaper), 1); return render(); }
    if (d.go) { const [v, sub] = d.go.split(':'); if (v === 'smarty') state.smartyTab = sub; go(v); if (v === 'settings' && sub) setTimeout(() => document.getElementById(sub)?.scrollIntoView({ block: 'start' }), 60); return; }
    if (d.devtab) { state.devTab = d.devtab; if (d.devtab === 'db' && !state.devCounts) return actions.devCount(); if (d.devtab === 'errors' && !state.devErr) return actions.devErrLoad(); return render(); }
    if (d.devtable) { state.devTable = d.devtable; db.table(d.devtable).toArray().then(rows => { state.devRowsAll = rows; state.devRows = rows.slice(0, 20).map(r => JSON.parse(JSON.stringify(r, (k, v) => typeof v === 'string' && v.length > 200 ? v.slice(0, 200) + '…' : v instanceof Uint8Array || v instanceof ArrayBuffer ? `[${v.byteLength} bytes]` : v))); render(); }); return; }
    if (d.devrmrole) { if (state.owner) removeRole(d.devrmrole); return render(); }
    if (d.devrmowner && !state.owner) return;
    if (d.devrmowner) { try { removeOwner(d.devrmowner); } catch (e) { toast(e.message, 'warn'); } return render(); }
    if (d.tmode) { state.timing.mode = d.tmode; if (d.tmode === 'preset') state.timing.minutes = Number(d.tmin); saveTiming(); return render(); }
    if (d.msrc) { music.source = d.msrc; return render(); }
    if (d.spcur) { loadSpotify(d.spcur).then(() => { if (state.focusRun.running && music.follow) musicPlay(); }).catch(e => toast(e.message, 'warn')); return; }
    if (d.mqplay != null && d.mqplay !== '') { const i = Number(d.mqplay); if (i >= 0) playLocal(i); return; }
    if (d.mqdel != null && d.mqdel !== '') { removeLocal(Number(d.mqdel)); return; }
    if (d.spapp) { e.preventDefault(); openSpotifyApp(d.spapp); return; }
    if (d.cmode) { const c = codeState(); c.mode = d.cmode; if (d.cmode === 'debug') c.step = 'review'; saveCode(); return render(); }
    if (d.cstep) { codeState().step = d.cstep; return render(); }
    if (d.cprob) { const p = PROBLEMS.find(x => x.id === d.cprob); if (p) loadProblem(p); return render(); }
    if (d.uisize) { writeJSON('prvlar-uisize', d.uisize); applyUiSize(); return render(); }
    if (d.smsuggest) return run(() => smartySend(d.smsuggest));
    if (d.smconv) { const c = state.smConvs.find(x => x.id === d.smconv); if (c) { saveConvs(); state.smConv = c.id; state.smartyChat = c.msgs; state.smDrawer = false; state.smartyTab = 'chat'; } return render(); }
    if (d.smren) { const c = state.smConvs.find(x => x.id === d.smren); const t = c && prompt('Rename chat', c.title); if (t && t.trim()) { c.title = t.trim().slice(0, 60); saveConvs(); setSetting('smarty-convs', state.smConvs).catch(() => {}); } return render(); }
    if (d.smdel) { if (!confirm('Delete this chat?')) return; state.smConvs = state.smConvs.filter(x => x.id !== d.smdel); if (state.smConv === d.smdel) { state.smConv = null; state.smartyChat = []; } setSetting('smarty-convs', state.smConvs).catch(() => {}); return render(); }
    if (d.smact) {
      const [a, i] = d.smact.split(':'), th = state.smartyChat || [], m = th[+i]; if (!m) return;
      if (a === 'copy') { navigator.clipboard?.writeText(m.text).then(() => { state.notice = 'Copied.'; render(); }).catch(() => {}); return; }
      if (a === 'speak') return run(() => toggleSpeak(m.text.replace(/```[\s\S]*?```/g, ' ').replace(/[$*#`]/g, ''), 'sm' + i));
      if (a === 'regen') { const q = th[+i - 1]?.text; if (!q) return; th.splice(+i - 1, 2); return run(() => smartySend(q)); }
      return;
    }
    if (d.fbup) { const i = +d.fbup, o = state.fb.order; [o[i - 1], o[i]] = [o[i], o[i - 1]]; saveFb(); return render(); }
    if (d.findimg) { const [sc, i] = d.findimg.split(':'); return run(() => findImage(sc, +i)); }
    if (d.zoom) return zoomImage(d.zoom);
    if (d.figpage) return run(() => showFigure(d.figpage));
    if (d.smtab) { state.smartyTab = d.smtab; return render(); }
    if (d.smattrm) { state.smAtt = (state.smAtt || []).filter(a => a.id !== d.smattrm); return render(); }
    if (d.smskill) { state.smSkill = d.smskill; state.smPlus = false; state.smPickSkill = false; state.smSuggest = null; return render(); }
    if (d.skilledit) { state.skillEdit = { ...skillsList().find(x => x.id === d.skilledit) }; state.smartyTab = 'skills'; return render(); }
    if (d.skilldel) { const x = skillsList().find(y => y.id === d.skilldel); if (x && confirm(`Delete the skill “${x.title}”?`)) { saveSkills(removeSkill(skillsList(), x.id)); if (state.smSkill === x.id) state.smSkill = null; } return render(); }
    if (d.smpick) { const q = state.practice?.items.find(x => x.id === d.smpick.split(':')[0]); if (q && !(q.id in state.practice.answers)) { state.practice.answers[q.id] = +d.smpick.split(':')[1]; render(); } return; }
    if (ED.onClick(d, e)) return;
    if (d.view) return go(d.view);
    if (d.open) { selectDoc(d.open); state.studyTab = 'map'; return go('study'); }
    if (d.del) return run(() => deleteDoc(d.del));
    if (d.toggle) { state.collapsed.has(d.toggle) ? state.collapsed.delete(d.toggle) : state.collapsed.add(d.toggle); return render(); }
    if (d.docnode) { const [docId, nodeId] = d.docnode.split(':'); selectDoc(docId); if (nodeId === 'root') { state.studyTab = 'notes'; return go('study'); } return openSection(nodeId, d.tab || 'content'); }
    if (d.node) {
      const doc = current();
      if (d.node === 'root' || (chartNodes(outline(doc))[0]?.id === d.node && !outline(doc).find(n => n.id === d.node)?.text)) { state.selected = d.node; state.studyTab = 'outline'; return go('study'); }
      return openSection(d.node, d.tab || (state.view === 'section' ? state.sectionTab : 'content'));
    }
    if (d.attempt) return run(() => openAttempt(d.attempt));
    if (d.q) return gotoQ(Number(d.q));
    if (d.flag) {
      const on = !state.flags.has(d.flag);
      on ? state.flags.add(d.flag) : state.flags.delete(d.flag);
      b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on));
      return saveDraft();
    }
    if (d.themeSet) { state.theme = d.themeSet; writeJSON('prvlar-theme', state.theme); applyTheme(); return render(); }
    if (d.stab) { if (state.view === 'study' && ['map', 'outline', 'notes'].includes(d.stab)) { state.studyTab = d.stab; return render(); } state.sectionTab = d.stab; if (state.view !== 'section') return go('section'); return render(); }
    if (d.stab2) { state.sectionTab = d.stab2; return render(); }
    if (d.prompt) return run(() => d.scope === 'chat' ? sendChat(d.prompt) : sendAsk(d.prompt));
  });

  app.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'lm-doc') { selectDoc(t.value); return render(); }
    if (t.id === 'note-tag') { const n = getActiveNote(); if (n) { n.subjectTag = t.value; scheduleSaveNote(n); } return; }
    if (t.matches?.('[data-scanfiles]')) { addScanModalFiles(t.files); t.value = ''; return; }
    if (t.matches('[data-import]')) { const files = [...t.files]; t.value = ''; return run(() => importFiles(files)); }
    if (t.dataset.pref099) { if (t.dataset.pref099 === 'age') { if (t.checked) confirmAdult(); else clearAdult(); return render(); } if (t.dataset.pref099 === 'ai') localStorage.setItem('prvlar-ai-consent', t.checked ? '1' : '0'); else setCrashEnabled(t.checked); return render(); }
    if (t.matches('[data-restore]')) { const f = t.files[0]; t.value = ''; return run(() => restoreBackup(f)); }
    if (t.id === 'docpick') { selectDoc(t.value); return render(); }
    if (t.id === 'exam-pick') { writeJSON('prvlar-exam-pick', { ...pick(), id: t.value, level: 0 }); return render(); }
    if (t.id === 'exam-size') { writeJSON('prvlar-exam-pick', { ...pick(), size: Number(t.value) || 20 }); return render(); }
    if (t.id === 'tm-h-in' || t.id === 'tm-m-in') { const h = Number(document.getElementById('tm-h-in')?.value) || 0, m = Number(document.getElementById('tm-m-in')?.value) || 0; state.timing.minutes = Math.max(1, h * 60 + m); saveTiming(); return; }
    if (t.id === 'pb-name' || t.id === 'pb-dur' || t.id === 'pb-topics' || t.dataset.pbf) {
      const b = state.pb; if (!b) return;
      if (t.id === 'pb-name') b.name = t.value; else if (t.id === 'pb-dur') b.durationMin = Number(t.value); else if (t.id === 'pb-topics') b.topics = t.value;
      else { const s = b.sections[Number(t.closest('[data-pbsec]').dataset.pbsec)]; s[t.dataset.pbf] = t.dataset.pbf === 'name' || t.dataset.pbf === 'type' ? t.value : Number(t.value); }
      const el = document.getElementById('pb-sum'); if (el) el.innerHTML = pbSummary(b);
      return;
    }
    if (t.id === 'tm-perq') { state.timing.perQ = Number(t.value); saveTiming(); return; }
    if (t.id === 'tm-practice') { state.timing.practice = t.checked; saveTiming(); return; }
    if (t.id === 'focus-stopend') { state.focusPrefs.stopAtEnd = t.checked; writeJSON('prvlar-focus', state.focusPrefs); return; }
    if (t.id === 'focus-sleep') { state.focusPrefs.sleep = Number(t.value); writeJSON('prvlar-focus', state.focusPrefs); return; }
    if (t.id === 'music-follow') { state.focusPrefs.musicFollow = music.follow = t.checked; writeJSON('prvlar-focus', state.focusPrefs); return; }
    if (t.matches?.('[data-musicfiles]')) { const n = addLocalFiles(t.files || []); if (!n) toast('No audio files found.', 'warn'); else if (music.q.at >= 0 && !music.playing) playLocal(music.q.at); t.value = ''; return; }
    if (t.dataset?.devflag) { if (!canDo('beta') && !canDo('dev')) return; setFlag(t.dataset.devflag, t.checked); return render(); }
    if (t.id === 'sync-auto' || t.id === 'sync-encrypt' || t.id === 'sync-keys') { setSyncPrefs({ [t.id.slice(5)]: t.checked }); if (t.id === 'sync-encrypt' && t.checked && !hasPassphrase()) actions.cloudPass(); return render(); }
    if (t.id === 'clang') { const c = codeState(); const fresh = c.src.trim() === starter(c.problem, c.lang).trim(); c.lang = t.value; if (fresh) c.src = starter(c.problem, c.lang); c.run = null; saveCode(); return render(); }
    if (t.id === 'ctopic' || t.id === 'clevel') { codeState()[t.id === 'ctopic' ? 'topic' : 'level'] = t.value; return render(); }
    if (t.id === 'cconcept') { codeState().concept = t.value; return; }
    if (t.id === 'ob-stream' || t.id === 'set-stream') { writeJSON('prvlar-stream', t.value); if (t.id === 'set-stream') render(); return; }
    if (t.id === 'runner-url' || t.id === 'runner-key') { const r = runnerCfg(); r[t.id === 'runner-url' ? 'url' : 'key'] = t.value.trim(); writeJSON('prvlar-runner', r); return; }
    if (t.id === 'csrc') { codeState().src = t.value; saveCode(); return; }
    if (t.id === 'ctests') { codeState().tests = t.value; return; }
    if (t.id === 'cplan') { codeState().myPlan = t.value; return; }
    if (t.id === 'cbug') { codeState().bug = t.value; return; }
    if (t.id === 'ob-name' || t.id === 'set-name') { writeJSON('prvlar-name', t.value.trim().slice(0, 40)); return; }
    if (t.id === 'smmodel') { state.smModel = t.value; return render(); }
    if (t.id === 'aivision') { state.ai.vision = t.checked; saveAi(); return render(); }
    if (t.id === 'fb-on') { state.fb.on = t.checked; saveFb(); return render(); }
    if (t.id === 'docsonly') { writeJSON('prvlar-docs-only', t.checked); return render(); }
    if (t.matches('[data-glassbg]')) { const f = t.files[0]; t.value = ''; return run(() => pickGlassBg(f)); }
    if (t.matches('[data-rpshot]')) { const f = t.files[0]; t.value = ''; if (!f) return; if (f.size > 6 * 1048576) return toast('Screenshot too big (6 MB max).', 'warn'); const fr = new FileReader(); fr.onload = () => { state.reportForm.text = document.getElementById('rp-text')?.value || state.reportForm.text; state.reportForm.shot = fr.result; render(); }; fr.readAsDataURL(f); return; }
    if (t.id === 'rp-auto') { if (t.checked && !isAdult()) { t.checked = false; state.ageAsk = { what: 'send crash reports automatically' }; return render(); } writeJSON('prvlar-report-auto', t.checked); return; }
    if (t.matches('[data-smattach]')) { const fs = [...t.files]; t.value = ''; state.smPlus = false; return run(() => addAttachments(fs)); }
    if (t.matches('[data-packfile]')) {
      const f = t.files[0], pass = packPass(); t.value = ''; if (!f) return;
      return run(async () => {
        if (!state.owner) throw Error('Sign in with an owner Google account first.');
        if (!pass) throw Error('Type the owner-pack passphrase first, then pick the file.');
        let env; try { env = JSON.parse(await f.text()); } catch { throw Error('Pick owner-pack.json (unzip the download first).'); }
        if (!isPackEnvelope(env)) throw Error('This is not a Prvlar owner pack.');
        const local = t.dataset.packfile === 'local';
        const r = await ui.ownerPack.install(env, pass, { upload: !local }); state.packStatus = ui.ownerPack.status();
        toast(local ? 'Owner pack active on this device.' : r.driveError ? `Owner pack active on this device, but not saved to Drive: ${r.driveError}` : 'Owner pack uploaded to your Drive and active on this device.', r.driveError ? 'warn' : 'ok');
      });
    }
    if (t.matches('[data-paperpdf]')) { const files = [...t.files]; t.value = ''; return run(() => addPaperFiles(files)); }
    if (ED.onChange(t)) return;
    if (t.dataset.multi !== undefined) {
      const id = t.dataset.multi, set = new Set(Array.isArray(state.answers[id]) ? state.answers[id] : []);
      t.checked ? set.add(Number(t.value)) : set.delete(Number(t.value));
      state.answers[id] = [...set].sort(); saveDraft(); t.closest('.option')?.classList.toggle('is-on', t.checked); refreshProgress(); return;
    }
    if (t.id === 'aimode') { state.ai = { mode: t.value, url: '', model: '' }; state.conn = null; saveAi(); return render(); }
    if (t.dataset.todo) return run(async () => { const p = state.plans.find(x => x.id === t.dataset.todo); if (!p) return; p.done = t.checked; await savePlan(p); await rescheduleReminders().catch(() => {}); render(); });
    if (t.dataset.remind) { state.remind[t.dataset.remind] = t.checked; writeJSON('prvlar-remind', state.remind); return run(async () => { if (t.checked && state.notifPerm !== 'granted') state.notifPerm = await askPermission(); await rescheduleReminders(); render(); }); }
    if (t.id === 'remind-time') { if (/^\d\d:\d\d$/.test(t.value)) { state.remind.time = t.value; writeJSON('prvlar-remind', state.remind); rescheduleReminders().catch(() => {}); } return; }
    if (t.dataset.goal) { const n = Math.round(Number(t.value)); if (n > 0) { state.goals[t.dataset.goal] = n; writeJSON('prvlar-goals', state.goals); loadPrefs(); } return render(); }
    if (t.dataset.focus) { const n = Math.round(Number(t.value)); if (n > 0) { state.focusPrefs[t.dataset.focus] = n; writeJSON('prvlar-focus', state.focusPrefs); loadPrefs(); if (state.focusRun.phase === 'idle') state.focusRun.left = null; } return render(); }
    if (t.id === 'focus-doc') { state.focusRun.docId = t.value || null; saveRun(); return; }
    if (t.id === 'focus-auto') { state.focusPrefs.autoNext = t.checked; writeJSON('prvlar-focus', state.focusPrefs); return render(); }
    if (t.id === 'autoupdate') { writeJSON('prvlar-update', { ...updPrefs(), auto: t.checked }); return render(); }
    if (t.id === 'autocards') { writeJSON('prvlar-autocards', t.checked); return render(); }
    if (t.id === 'tts-rate') { state.reading.rate = Number(t.value) || 1; writeJSON('prvlar-reading', state.reading); return; }
    if (t.id === 'font-size') { state.reading.size = Number(t.value) || 1; writeJSON('prvlar-reading', state.reading); applyReading(); return render(); }
    if (t.id === 'remember') { state.remember = t.checked; writeJSON('prvlar-remember', state.remember); saveKey(); return render(); }
    if (t.type === 'radio' && t.dataset.answer !== undefined) {
      state.answers[t.dataset.answer] = t.value; saveDraft();
      t.closest('.options')?.querySelectorAll('.option').forEach(l => l.classList.toggle('is-on', l.contains(t)));
      refreshProgress();
    }
  });

  app.addEventListener('submit', e => {
    const f = e.target.closest('form[data-form="spotify"]'); if (!f) return; e.preventDefault();
    const v = f.querySelector('#sp-url').value; state.spInput = v;
    loadSpotify(v).then(() => { if (state.focusRun.running && music.follow) musicPlay(); }).catch(err => toast(err.message, 'warn'));
  });

  app.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'guide-goal') { state.guideDraft = t.value; return; }
    if (t.id === 'note-title') { const n = getActiveNote(); if (n) { n.title = t.value; scheduleSaveNote(n); } return; }
    if (t.dataset.noteblockText !== undefined) {
      const n = getActiveNote();
      const blk = n?.blocks?.find(b => b.id === t.dataset.noteblockText && b.type === 'text');
      if (blk) { blk.content = t.value; scheduleSaveNote(n); }
      return;
    }
    if (t.id === 'notes-q') {
      state.notesQ = t.value;
      clearTimeout(notesSearchTimer);
      notesSearchTimer = setTimeout(() => {
        const el = document.getElementById('notes-q');
        if (!el || document.activeElement !== el) return;
        const pos = el.selectionStart;
        render();
        const again = document.getElementById('notes-q');
        if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch { /* ignore */ } }
      }, 180);
      return;
    }
    if (/^fb-(gemini|groq|url|key|model)$/.test(t.id)) { state.fb[t.id.slice(3)] = t.value; saveFb(); return; }
    if (t.id === 'smconvq') { state.smConvQ = t.value; render(); const el = document.getElementById('smconvq'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } return; }
    if (t.id === 'smartyq') { state.smartyDraft = t.value; if (!state.smSkill && !t.value.startsWith('/')) { const sg = suggestSkill(t.value, skillsList())?.id || null; if (sg !== state.smSuggest) { state.smSuggest = sg; const w = document.getElementById('sm-extras-wrap'); if (w) w.innerHTML = smComposerExtras(); } } return; }
    if (t.id === 'smartysearch') { state.smartyQuery = t.value; render(); const el = document.getElementById('smartysearch'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } return; }
    if (t.id === 'cx-name') { state.lab.name = t.value; return; }
    if (t.id === 'pp-subject') { state.lab.ppSubject = t.value; return; }
    if (t.id === 'pp-url') { state.ppUrl = t.value; return; }
    if (t.id === 'uni-name' || t.id === 'uni-prog' || t.id === 'uni-sem') { writeJSON('prvlar-uni-me', { ...myUni(), [t.id.slice(4) === 'prog' ? 'program' : t.id.slice(4) === 'sem' ? 'semester' : 'name']: t.value }); return; }
    if (t.id === 'cx-text') { state.lab.pasted = t.value; return; }
    if (t.tagName === 'INPUT' && t.type === 'text' && t.dataset.answer !== undefined) { state.answers[t.dataset.answer] = t.value.replace(',', '.').trim(); saveDraft(); refreshProgress(); return; }
    if (t.tagName === 'TEXTAREA' && t.dataset.answer !== undefined) {
      state.answers[t.dataset.answer] = t.value; saveDraft(); refreshProgress();
      const wc = document.querySelector(`[data-wc="${CSS.escape(t.dataset.answer)}"]`);
      if (wc) wc.textContent = wordCount(t.value);
    } else if (t.id === 'apikey') {
      state.key = t.value; state.conn = null; saveKey();
      const k = t.value.trim();
      if (state.ai.mode === 'prvlar' && /^(AIza|gsk_|sk-)/.test(k)) {
        state.ai = { ...state.ai, mode: 'cloud' }; saveAi();
        const sel = document.getElementById('aimode'); if (sel) sel.value = 'cloud';
      }
      const det = document.getElementById('detected');
      if (det) { det.hidden = !k; if (k) det.innerHTML = `${icon('checkCircle', 16)}Detected: ${esc(providerFor(k).name)}`; }
    } else if (t.id === 'aiurl') { state.ai.url = t.value; state.conn = null; saveAi(); }
    else if (t.id === 'focus-vol') { state.focusPrefs.volume = Number(t.value); setAmbientVolume(state.focusPrefs.volume); writeJSON('prvlar-focus', state.focusPrefs); }
    else if (t.id === 'font-size') { document.documentElement.style.setProperty('--fs', t.value); const v = document.querySelector('.size-val'); if (v) v.textContent = Math.round(t.value * 100) + '%'; }
    else if (t.id === 'aimodel') { state.ai.model = t.value; state.conn = null; saveAi(); }
    else if (t.dataset.note !== undefined) {
      state.notes[noteKey(t.dataset.note)] = t.value; persistNotes();
      const s = document.querySelector(`[data-note-status="${CSS.escape(t.dataset.note)}"]`); if (s) s.textContent = 'Saved.';
    } else if (t.id === 'drawerq') {
      state.drawerQ = t.value; const pos = t.selectionStart;
      updateDrawerInPlace();
      const q = document.getElementById('drawerq'); q?.focus(); try { q.setSelectionRange(pos, pos); } catch { /* search inputs */ }
    } else if (t.id === 'smevq') { if (state.smEv) state.smEv.draft = t.value;
    } else if (t.id === 'gsearch' || t.id === 'lsearch') {
      state.search = t.value;
      clearTimeout(searchTimer);
      const id = t.id;
      searchTimer = setTimeout(() => {
        const el = document.getElementById(id);
        if (!el || document.activeElement !== el) return;
        const pos = el.selectionStart;
        if (state.view !== 'library') { if (!state.search.trim()) return; go('library'); } else render();
        const again = document.getElementById(id); if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch { /* ignore */ } }
      }, 220);
    }
  });

  app.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && e.target.id === 'guide-goal') { e.preventDefault(); return run(() => actions.guideStart()); }
    if (e.key === 'Enter' && !e.shiftKey && (e.target.id === 'askq' || e.target.id === 'chatq' || e.target.id === 'smartyq')) { e.preventDefault(); return run(() => actions[e.target.id === 'askq' ? 'askSend' : e.target.id === 'smartyq' ? 'smartySend' : 'chatSend']()); }
    if (e.key === 'Escape' && state.showGrid) { state.showGrid = false; return render(); }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('g[data-node], g[data-toggle], [data-note-open]')) {
      e.preventDefault();
      const noteId = e.target.dataset.noteOpen;
      if (noteId) { state.noteId = noteId; state.notesTab = 'notes'; return render(); }
      const id = e.target.dataset.toggle || e.target.dataset.node, attr = e.target.dataset.toggle ? 'data-toggle' : 'data-node';
      e.target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      requestAnimationFrame(() => document.querySelector(`[${attr}="${CSS.escape(id)}"]`)?.focus());
    }
  });

  document.addEventListener('selectionchange', () => {
    const s = readSelection(), b = selButton();
    if (!s) { b.hidden = true; return; }
    state.sel = { text: s.text, before: s.before, after: s.after };
    const r = s.rect || document.activeElement?.getBoundingClientRect?.();
    b.hidden = false;
    if (r) { b.style.top = Math.max(8, Math.min(innerHeight - 52, (r.bottom || 0) + 8)) + 'px'; b.style.left = Math.max(8, Math.min(innerWidth - 180, (r.left || 0))) + 'px'; }
  });

  const hasFiles = e => Array.from(e.dataTransfer?.types || []).includes('Files');
  const setDragging = on => { state.dragging = on; document.querySelector('.shell')?.classList.toggle('is-dragging', on); };
  window.addEventListener('dragenter', e => { if (hasFiles(e)) { e.preventDefault(); dragDepth++; setDragging(true); } });
  window.addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener('dragleave', e => { if (hasFiles(e) && --dragDepth <= 0) { dragDepth = 0; setDragging(false); } });
  window.addEventListener('drop', e => {
    if (!hasFiles(e)) return;
    e.preventDefault(); dragDepth = 0; setDragging(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length) run(() => importFiles(files));
  });

  window.addEventListener('hashchange', () => { const v = location.hash.slice(1); if (VIEWS.includes(v) && v !== state.view) go(v, { push: false }); });

  let resizeTimer, wasWide = isWide(), lastWidth = window.innerWidth;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const nowWide = isWide(), widthChanged = window.innerWidth !== lastWidth;
      if ((state.view === 'study' && state.studyTab === 'map' && widthChanged) || (state.view === 'section' && nowWide !== wasWide)) render();
      wasWide = nowWide; lastWidth = window.innerWidth;
    }, 200);
  });

  try {
    const mq = matchMedia('(prefers-color-scheme: dark)'), onScheme = () => { if (state.theme === 'system') { applyTheme(); render(); } };
    if (mq.addEventListener) mq.addEventListener('change', onScheme); else mq.addListener(onScheme);
  } catch { /* very old WebView */ }

  window.addEventListener('error', e => autoReport(e.error || e.message));
  window.addEventListener('unhandledrejection', e => autoReport(e.reason));

  if (isNative() && platform() === 'android') {
    import('@capacitor/app').then(({ App }) => App.addListener('backButton', ({ canGoBack }) => {
      if (ui.guide?.state?.active) { ui.guide.stop(); return; }
      if (state.drawer) return closeDrawer();
      if (state.scanCamModal) return closeScanCamModal();
      if (state.scanTextModal) { state.scanTextModal = null; return render(); }
      if (state.smEv) { state.smEv = null; return render(); }
      if (state.showGrid) { state.showGrid = false; return render(); }
      if (state.fc) { state.fc = null; return render(); }
      if (state.view === 'notes' && state.noteId) { state.noteId = null; return render(); }
      if (canGoBack) history.back(); else App.exitApp();
    })).catch(() => {});
  }
}

export { reloadStudyData };
