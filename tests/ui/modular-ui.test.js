import test from 'node:test';
import assert from 'node:assert/strict';
import { readRepoFile, readAllUiJs } from '../helpers/sources.js';
import { CRISIS_HELPLINES, crisisHelplineReply } from '../../src/ai/safety.js';

function fnSlice(src, name) {
  const norm = src.replace(/\r\n/g, '\n');
  const start = norm.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `Could not find function ${name}`);
  const rest = norm.slice(start);
  const end = rest.indexOf('\n}\n');
  assert.ok(end > 0, `Could not find end of function ${name}`);
  return rest.slice(0, end + 2);
}

test('src/main.js is a slim boot entry (<220 lines) and src/ui views wire Study Notes, 4-route Smarty, and Guide Mode', () => {
  const mainLines = readRepoFile('src/main.js').trim().split('\n').length;
  assert.ok(mainLines < 220, 'src/main.js should be < 220 lines, got ' + mainLines);

  const ui = readAllUiJs();
  assert.match(ui, /routeSmartyRequest/);
  assert.match(ui, /mountHandwritingCanvases/);
  assert.match(ui, /scanDocumentFlow/);
  assert.match(ui, /createGuideController/);
});

test('crisisHelplineHTML renders CRISIS_HELPLINES names and tel: contacts without duplicating raw bullets', () => {
  const modals = readRepoFile('src/ui/modals.js');
  const fnSrc = fnSlice(modals, 'crisisHelplineHTML');
  assert.doesNotMatch(fnSrc, /h\.(label|region|phone)\b/);
  assert.match(fnSrc, /h\.name/);
  assert.match(fnSrc, /h\.contact/);

  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = () => '';
  const crisisHelplineHTML = new Function('CRISIS_HELPLINES', 'esc', 'icon', `return (${fnSrc});`)(CRISIS_HELPLINES, esc, icon);

  const html = crisisHelplineHTML(crisisHelplineReply().text);
  for (const h of CRISIS_HELPLINES) {
    assert.ok(html.includes(esc(h.name)), `Missing helpline name: ${h.name}`);
    assert.ok(html.includes(esc(h.contact)), `Missing helpline contact: ${h.contact}`);
    assert.ok(html.includes(`href="tel:${h.contact}"`), `Missing tel: link for ${h.contact}`);
  }
  assert.ok(!html.includes('- Tele-MANAS'), 'Should not duplicate raw markdown bullet list');

  const smarty = readRepoFile('src/ui/views/smarty.js');
  const shell = readRepoFile('src/ui/shell.js');
  assert.match(smarty, /crisisHelplineHTML\(''\)/);
  assert.match(shell, /crisisHelplineHTML\(''\)/);
  assert.doesNotMatch(smarty, /crisisHelplineHTML\(m\.text\)/);
  assert.doesNotMatch(shell, /crisisHelplineHTML\(r\.text\)/);
});

test('smEvRun("ask") runs classifyIntent before requireAi and smartyConsent and has no dead catch branch', () => {
  const shell = readRepoFile('src/ui/shell.js');
  const fn = fnSlice(shell, 'smEvRun');
  const askStart = fn.indexOf("if (id === 'ask')");
  const askEnd = fn.indexOf("\n  const ai = requireAi('use Smarty on this screen');", askStart);
  assert.ok(askStart >= 0 && askEnd > askStart, 'Could not isolate ask branch in smEvRun');
  const ask = fn.slice(askStart, askEnd);

  const iClassify = ask.indexOf('classifyIntent(');
  const iBlockReturn = ask.indexOf('return;', iClassify);
  const iRequire = ask.indexOf("requireAi('use Smarty on this screen')");
  const iConsent = ask.indexOf('smartyConsent()');
  const iRoute = ask.indexOf('routeSmartyRequest(');

  assert.ok(iClassify >= 0 && iBlockReturn > iClassify, 'classifyIntent must short-circuit blocked queries');
  assert.ok(iRequire > iBlockReturn, 'requireAi must run after safety/security pre-check');
  assert.ok(iConsent > iRequire, 'smartyConsent must run after requireAi');
  assert.ok(iRoute > iConsent, 'routeSmartyRequest must run after requireAi and smartyConsent');
  assert.doesNotMatch(ask, /Add an AI key\|Enter your AI server/);
});

test('removeStudyNote deletes scannedDoc pdfBlobId and imgBlobId blobs', () => {
  const notes = readRepoFile('src/ui/views/notes.js');
  const fn = fnSlice(notes, 'removeStudyNote');
  assert.match(fn, /deleteBlob\(b\.pdfBlobId\)/);
  assert.match(fn, /deleteBlob\(p\.imgBlobId\)/);
  assert.match(fn, /scanThumbUrls\.delete\(p\.imgBlobId\)/);
});

test('viewSettings restores isElectron() Windows PC label', () => {
  const more = readRepoFile('src/ui/views/more.js');
  assert.match(more, /import\s*\{[^}]*\bisElectron\b[^}]*\}\s*from\s*'\.\.\/\.\.\/core\/platform\.js'/);
  const fn = fnSlice(more, 'viewSettings');
  assert.match(fn, /isElectron\(\)\s*\?\s*'Windows PC'\s*:\s*'browser'/);
});

