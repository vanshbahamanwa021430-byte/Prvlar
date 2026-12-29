import { icon } from '../core/icons.js';
import { platform as gatePlatform, isNative, platform } from '../core/platform.js';
import { needsWelcome } from '../cloud/gate.js';
import { cloudAvailable, preloadGis, account } from '../cloud/cloud.js';
import { CATEGORIES as REP_CATS } from '../ai/aireport.js';
import { CRISIS_HELPLINES } from '../ai/safety.js';
import {
  VERSION, state, esc, logo, userName, userStream, uiSizeSeg,
  aiAvailable, STREAMS, ED, readJSON, examLive, paras, ui
} from './context.js';

export function crisisHelplineHTML(message = '') {
  const items = CRISIS_HELPLINES.map(h => {
    const contact = String(h.contact || '').trim();
    const digits = contact.replace(/[^0-9+]/g, '');
    const link = digits && /^[\d+\-() ]+$/.test(contact) ? `<a href="tel:${esc(digits)}">${esc(contact)}</a>` : `<span>${esc(contact)}</span>`;
    return `<li><div><b>${esc(h.name || '')}</b></div>${link}</li>`;
  }).join('');
  const lead = String(message || '').split(/\n\s*-\s+/)[0].trim();
  const bodyText = lead || 'If you are going through a difficult time, please reach out to someone who can help right now.';
  return `<section class="crisis-card" role="alert" aria-label="Support resources">
<h3>${icon('heart', 18)}Support is available</h3>
<p>${esc(bodyText)}</p>
<ul class="crisis-list">${items}</ul>
<p class="fine">If you are in immediate physical danger, please call your local emergency services or go to the nearest hospital.</p>
</section>`;
}

export function welcomeHTML() {
  const busy = state.busy === 'sync';
  if (cloudAvailable()) preloadGis();
  return `<div class="onboard welcome-gate" role="dialog" aria-modal="true" aria-label="Welcome"><div class="ob-card card"><span class="ob-art">${logo()}</span><h1>Welcome to Prvlar</h1><p>Sign in to back up and sync your study across devices, in your own Google Drive. Or keep everything on this device.</p>${cloudAvailable() ? `<button class="btn primary big block g-btn" data-action="gateSignIn"${state.busy ? ' disabled' : ''}>${busy ? '<span class="spin"></span>' : icon('login', 20)}Sign in with Google</button>` : `<button class="btn primary big block g-btn" disabled aria-disabled="true">${icon('login', 20)}Sign in with Google</button><p class="fine gate-soon">Google sign-in is not available in this browser yet. Continue without an account; everything works on this device.</p>`}<button class="btn ghost block" data-action="gateGuest">Continue without account</button><p class="fine">Works fully offline. You can sign in later in Settings.</p></div></div>`;
}

export function onboardingHTML() {
  if (['dev', 'privacy', 'terms', 'about'].includes(state.view)) return '';
  if (needsWelcome({ available: cloudAvailable(), soon: gatePlatform() === 'ios', signedIn: !!account(), entry: readJSON('prvlar-entry', '') })) return welcomeHTML();
  if (readJSON('prvlar-onboarded', false)) return '';
  const step = state.onStep || 0;
  const body = step === 0 ? `<span class="ob-art">${logo()}</span><h1>Welcome to Prvlar</h1><p>Turn your notes into a study map, practise with tests made for you, and ask Smarty when you’re stuck.</p><label class="field"><span>What should we call you?</span><input class="input" id="ob-name" value="${esc(userName())}" placeholder="Your name (optional)" autocomplete="nickname" maxlength="40"></label><label class="field"><span>What do you study?</span><select class="input select" id="ob-stream"><option value="">Choose (optional)</option>${STREAMS.map(([v, l]) => `<option value="${v}"${userStream() === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`
    : step === 1 ? `<span class="ob-art">${icon('type', 44)}</span><h1>Make it comfortable</h1><p>Choose a text size. You can change this and the theme any time in Settings.</p>${uiSizeSeg()}`
      : `<span class="ob-art">${icon('lock', 44)}</span><h1>Your study stays with you</h1><p>Documents and progress are saved only on this device. AI features use your own free AI key (or your own server); you can add it now or later.</p>${ED.obAi()}`;
  return `<div class="onboard" role="dialog" aria-modal="true" aria-label="Welcome"><div class="ob-card card">${body}<div class="ob-dots" aria-hidden="true">${[0, 1, 2].map(i => `<i class="${i === step ? 'is-on' : ''}"></i>`).join('')}</div><div class="ob-acts">${step ? '<button class="btn outline" data-action="obBack">Back</button>' : '<button class="btn outline" data-action="obDone">Skip</button>'}${step < 2 ? '<button class="btn primary" data-action="obNext">Next</button>' : '<button class="btn outline" data-action="obKey">Add AI key</button><button class="btn primary" data-action="obDone">Start</button>'}</div></div></div>`;
}

export function ageModalHTML() {
  if (!state.ageAsk) return '';
  return `<div class="sheet-backdrop" data-action="ageCancel"></div><section class="sheet age-sheet" role="dialog" aria-modal="true" aria-labelledby="age-h"><h2 class="h2" id="age-h">${icon('info', 20)}Confirm your age</h2>
<p>Online AI, Google sign-in and cloud features and problem reports are for users aged 18 or over. Everything else works offline without this.</p>
<label class="radio-row age-ok"><input type="checkbox" id="age-ok"> I'm 18 or older</label>
${state.ageAsk.err ? `<p class="fine age-err" role="alert">${esc(state.ageAsk.err)}</p>` : ''}<p class="fine">Prvlar stores only that you confirmed and the date.</p>
<div class="row"><button class="btn primary" data-action="ageConfirm">${icon('check', 18)}Confirm</button><button class="btn outline" data-action="ageCancel">Cancel</button></div>
<p class="fine">This is a self-declaration. It is not parental consent.</p></section>`;
}

export function reportSheetHTML() {
  const r = state.aiRep;
  if (!r) return '';
  return `<div class="sheet-backdrop" data-action="aiRepCancel"></div><section class="sheet airep-sheet" role="dialog" aria-modal="true" aria-labelledby="airep-h"><h2 class="h2" id="airep-h">${icon('flag', 20)}Report this AI answer</h2>
<fieldset class="airep-cats"><legend class="sr-only">What is wrong?</legend>${REP_CATS.map(([k, l]) => `<label class="radio-row"><input type="radio" name="airep-cat" value="${k}"> ${l}</label>`).join('')}</fieldset>
<label class="field"><span>Note (optional)</span><textarea class="input" id="airep-note" rows="3" maxlength="1000" placeholder="What should it have said?"></textarea></label>
<p class="fine">Saved on this device: the answer text and a short excerpt of the context (never whole documents). Keys, emails and phone numbers are removed.</p>
<div class="row"><button class="btn primary" data-action="aiRepSend">${icon('send', 17)}Report</button><button class="btn outline" data-action="aiRepCancel">Cancel</button></div></section>`;
}

export function keyHelpHTML() {
  if (aiAvailable() && !state.freeLimit) return '';
  const r = state.khRes;
  return `<section class="card key-help" aria-labelledby="kh-h"><h2 class="h3" id="kh-h">${icon('sparkles', 20)}Get a free AI key</h2><p class="fine">Smarty needs an AI key. A free key from a supported AI provider takes about a minute.</p>
<a class="btn primary block" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">${icon('share', 18)}Get a free key</a>
<ol class="kh-steps"><li>Sign in with your Google account.</li><li>Tap <b>Create API key</b>.</li><li>Copy the key and paste it here.</li></ol>
<div class="composer"><input class="input" id="kh-key" type="password" placeholder="Paste your key" autocomplete="off" autocapitalize="off" spellcheck="false"><button class="btn outline" data-action="khTest"${state.busy ? ' disabled' : ''}>${state.busy === 'kh' ? '<span class="spin"></span>' : icon('checkCircle', 18)}Test key</button></div>
${r ? `<p class="status ${r.ok ? 'ok' : 'warn'}" role="status">${esc(r.text)}</p>` : ''}
<p class="fine">Keys from the other supported providers (Settings › AI providers) work the same way.</p></section>`;
}

export const timeUpHTML = () => state.timeUp && examLive()
  ? `<div class="onboard" role="alertdialog" aria-modal="true" aria-labelledby="tu-h"><div class="ob-card card"><span class="ob-art">${icon('hourglass', 44)}</span><h1 id="tu-h">Time’s up</h1><p>Your answers will be submitted in <b data-tu>${Math.max(0, 10 - Math.floor((Date.now() - state.timeUp) / 1000))}</b> s.</p><div class="ob-acts"><button class="btn primary" data-action="timeUpNow">Submit now</button></div></div></div>`
  : '';

const releaseNotesHTML = md => md.split(/\r?\n/).map(l => {
  const h = l.match(/^#{1,6}\s+(.*)/);
  if (h) return `<b>${esc(h[1])}</b>`;
  return esc(l.replace(/^\s*[-*]\s+/, '• ').replace(/\*\*(.+?)\*\*/g, '$1'));
}).join('<br>');

export function updateDialogHTML() {
  const r = state.update.release, u = state.update, android = isNative() && platform() === 'android';
  return `<div class="sheet-backdrop" data-action="closeUpdate"></div><section class="sheet update-sheet" role="dialog" aria-modal="true" aria-labelledby="updd-h">
<div class="sheet-head"><h2 id="updd-h">Update available</h2><button class="icon-btn" data-action="closeUpdate" aria-label="Close">${icon('x', 20)}</button></div>
<p class="muted">Prvlar <b>${esc(r.version)}</b> is out. You have ${esc(VERSION)}.${r.apk && android ? ` Download ${r.apk.size ? (r.apk.size / 1048576).toFixed(1) + ' MB' : ''}.` : ''}</p>
${r.notes ? `<div class="upd-notes">${releaseNotesHTML(r.notes)}</div>` : ''}
<p class="fine with-icon">${icon('lock', 15)}${android ? 'Your data stays: the update installs over this app. If Android asks, allow installs from Prvlar.' : 'Download the new version from the release page.'}</p>
${u.error ? `<p class="upd-status is-err">${icon('alert', 16)}${esc(u.error)}</p>` : ''}
<div class="row"><button class="btn primary big" data-action="doUpdate"${u.busy ? ' disabled' : ''}>${u.busy === 'download' ? `<span class="spin"></span>Downloading ${u.progress ? u.progress + '%' : ''}` : `${icon('download', 19)}Update`}</button><button class="btn outline big" data-action="closeUpdate">Later</button></div></section>`;
}

export function selExplainHTML() {
  const x = state.selExp;
  if (!x) return '';
  return `<div class="zoom-ov sel-exp-ov" role="dialog" aria-modal="true" aria-label="Smarty explains"><div class="card sel-exp"><div class="ask-head"><span class="ask-icon">${icon('smarty', 20)}</span><h2>Smarty explains</h2><button class="icon-btn soft" data-action="selExpClose" aria-label="Close">✕</button></div>
${x.image ? `<img class="sel-exp-img" src="${x.image}" alt="Selected area">` : `<blockquote class="sel-quote">${esc(x.text.slice(0, 400))}${x.text.length > 400 ? '…' : ''}</blockquote>`}
${x.busy ? '<p><span class="spin"></span> Smarty is explaining…</p>' : x.error ? `<p class="status warn">${esc(x.error)}</p>` : paras(x.explanation || '')}
<p class="fine">Made by Smarty from your selection only. Check it against your document.</p></div></div>`;
}

ui.onboardingHTML = onboardingHTML;
ui.timeUpHTML = timeUpHTML;
