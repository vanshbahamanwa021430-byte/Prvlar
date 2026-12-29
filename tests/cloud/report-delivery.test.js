import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { PUBLIC_REPORT_EMAIL, PUBLIC_REPORT_REPO, REMOTE_CONFIG_URL, buildReport, issueUrl, mailtoUrl } from '../../src/cloud/report.js';
import { makeReport, addReport, deleteAllReports } from '../../src/ai/aireport.js';
import { enqueue, enqueueProblemReport, flushReports, queued, wasSent, fetchOwnerReports, listProblemReports } from '../../src/cloud/reportsync.js';
import { setFreeProxy, setReportEndpoint, discoverRuntimeConfig, reportsConfigured, proxyAction } from '../../src/ai/ai.js';
import { readRepoFile } from '../helpers/sources.js';

const mem = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };

test('offline or unconfigured problem reports stay queued and never claim to be sent, then flush once reportUrl is live', async () => {
  const s = mem();
  setFreeProxy('');
  setReportEndpoint('');
  assert.equal(reportsConfigured(), false);
  const rep = enqueueProblemReport(buildReport({ text: 'Delete file bug on phone', kind: 'user', contact: 'student@test.com' }), s);
  assert.equal(queued(s).length, 1);

  const r1 = await flushReports(async () => ({ status: 0 }), s);
  assert.equal(r1.sent, 0);
  assert.equal(r1.left, 1);
  assert.equal(wasSent(rep.id, s), false);

  let actionSeen = '', payloadSeen = null;
  const r2 = await flushReports(async (action, data) => { actionSeen = action; payloadSeen = data; return { status: 200 }; }, s);
  assert.equal(r2.sent, 1);
  assert.equal(r2.left, 0);
  assert.equal(actionSeen, 'problemReport');
  assert.match(payloadSeen.text, /Delete file bug/);
  assert.equal(wasSent(rep.id, s), true);
  assert.equal(listProblemReports(s).length, 1);
});

test('installed Android/Windows apps discover reportUrl from remote GitHub Pages config.json when local config is blank', async () => {
  setFreeProxy('');
  setReportEndpoint('');
  const calls = [];
  const cfg = await discoverRuntimeConfig({
    isRemoteFallbackNeeded: true,
    fetchImpl: async u => {
      calls.push(u);
      if (u === './config.json') return { ok: true, json: async () => ({ freeProxy: '', freeToken: '', reportUrl: '' }) };
      return { ok: true, json: async () => ({ reportUrl: 'https://script.google.com/macros/s/AKfyLIVE_REPORT_123/exec' }) };
    }
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[1], REMOTE_CONFIG_URL);
  assert.equal(reportsConfigured(), true);
  assert.match(cfg.reportUrl, /AKfyLIVE_REPORT_123/);
  setReportEndpoint('');
});

test('Apps Script Code.gs accepts problemReport without requiring APP_TOKEN when token is blank, writes to ProblemReports sheet, and emails owner', () => {
  const code = readRepoFile('proxy/apps-script/Code.gs');
  const rows = [], mails = [];
  const sandbox = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => k === 'APP_TOKEN' ? 'tok1' : '', setProperty() {} }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    SpreadsheetApp: { create: () => ({ getId: () => 'sid', getSheetByName: () => null, insertSheet: () => ({ appendRow: r => rows.push(r), getLastRow: () => 1, getRange: () => ({ getValues: () => [['id']] }) }) }) },
    MailApp: { sendEmail: (...a) => mails.push(a) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ setMimeType: () => ({ text: t }) }) },
    Utilities: { DigestAlgorithm: { SHA_256: 1 }, computeDigest: () => [1, 2, 3, 4], formatDate: () => '2026-12-24' }
  };
  vm.runInNewContext(code, sandbox);
  const res = JSON.parse(sandbox.doPost({ postData: { contents: JSON.stringify({
    action: 'problemReport', token: 'tok1', eligible: true, device: 'device-00000000-0000-4000-8000-000000000000',
    data: { id: 'pr-1', kind: 'user', version: '0.10.0', platform: 'android', text: 'App froze on PDF', contact: 'user@example.com' }
  }) } }).text);
  assert.equal(res.status, 200);
  assert.ok(rows.length >= 2);
  assert.equal(mails[0][0], PUBLIC_REPORT_EMAIL);
  assert.ok(issueUrl(PUBLIC_REPORT_REPO, { text: 'Bug' }).includes(PUBLIC_REPORT_REPO));
  assert.ok(mailtoUrl(PUBLIC_REPORT_EMAIL, { text: 'Bug' }).startsWith('mailto:' + PUBLIC_REPORT_EMAIL));
});

test('Apps Script Code.gs accepts problemReport with blank token, enforces rate limit, rejects bad input, and combines listReports', () => {
  const code = readRepoFile('proxy/apps-script/Code.gs');
  const props = { APP_TOKEN: 'tok1', ALLOWED_AUD: 'aud1', GEMINI_KEY: 'AIzaFAKE' };
  const books = {}; let n = 0;
  const mk = () => {
    const sheets = {}; const id = 'ss' + (++n);
    const ss = {
      getId: () => id,
      getSheetByName: k => sheets[k] || null,
      insertSheet: k => {
        const rows = [];
        sheets[k] = {
          rows,
          appendRow: r => rows.push(r),
          getLastRow: () => rows.length,
          getRange: (r, c, nr) => ({ getValues: () => rows.slice(r - 1, r - 1 + nr).map(x => [x[c - 1]]) }),
          getDataRange: () => ({ getValues: () => rows.map(x => x.slice()) })
        };
        return sheets[k];
      }
    };
    books[id] = ss;
    return ss;
  };
  const mails = [];
  const sandbox = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    SpreadsheetApp: { create: () => mk(), openById: id => books[id] },
    MailApp: { sendEmail: (...a) => mails.push(a) },
    UrlFetchApp: { fetch: () => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify({ aud: 'aud1', email: PUBLIC_REPORT_EMAIL, email_verified: 'true', exp: String(Date.now() / 1000 + 600) }) }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ setMimeType: () => JSON.parse(t) }) },
    Utilities: { DigestAlgorithm: { SHA_256: 1 }, computeDigest: (_a, s) => [...createHash('sha256').update(s).digest()], formatDate: () => '2026-12-29' },
    JSON, Date, Number, String, Array, Math, Object, encodeURIComponent
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  const dev = 'device-00000000-0000-4000-8000-000000000001';
  const send = b => sandbox.doPost({ postData: { contents: JSON.stringify(b) } });

  // Blank token works for problemReport (client only knows reportUrl)
  const r0 = send({ action: 'problemReport', token: '', eligible: true, device: dev, data: { id: 'p-0', kind: 'user', text: 'Bug without token', version: '0.10.0', platform: 'win' } });
  assert.equal(r0.status, 200);
  // AI chat still requires APP_TOKEN
  assert.equal(send({ token: '', eligible: true, device: dev, payload: { messages: [{ role: 'user', content: 'hi' }] } }).status, 403);
  // Empty problemReport rejected
  assert.equal(send({ action: 'problemReport', token: '', eligible: true, device: dev, data: { id: 'p-empty', kind: 'user', text: '' } }).status, 400);
  // Duplicate ignored
  assert.equal(send({ action: 'problemReport', token: '', eligible: true, device: dev, data: { id: 'p-0', kind: 'user', text: 'Bug without token' } }).body.duplicate, true);
  // Rate limit 10/device/day
  for (let i = 1; i < 10; i++) {
    assert.equal(send({ action: 'problemReport', token: '', eligible: true, device: dev, data: { id: 'p-' + i, kind: 'user', text: 'Bug ' + i } }).status, 200);
  }
  assert.equal(send({ action: 'problemReport', token: '', eligible: true, device: dev, data: { id: 'p-10', kind: 'user', text: 'Bug 10' } }).status, 429);
  // AI report + listReports returns combined reports + problemReports
  assert.equal(send({ action: 'report', token: 'tok1', eligible: true, device: dev, data: { id: 'a-1', category: 'inaccurate', answer: 'Wrong answer', version: '0.10.0' } }).status, 200);
  const list = send({ action: 'listReports', token: 'tok1', device: dev, idToken: 'owner-tok' });
  assert.equal(list.status, 200);
  assert.equal(list.body.reports.length, 1);
  assert.equal(list.body.problemReports.length, 10);
});

test('flushReports dispatches AI and problem reports in FIFO order, stops on 429/500, and deleteAllReports clears problem reports', async () => {
  const s = mem();
  const ai = addReport(makeReport({ category: 'inaccurate', answer: 'Wrong fact', version: '0.10.0' }), s);
  enqueue(ai.id, s);
  const pr = enqueueProblemReport(buildReport({ text: 'Crash opening deck', kind: 'auto', error: Error('boom') }), s);
  const seen = [];
  const rFail = await flushReports(async (action, data) => { seen.push([action, data.id]); return { status: 429 }; }, s);
  assert.deepEqual(rFail, { sent: 0, left: 2 });
  assert.deepEqual(seen, [['report', ai.id]]);

  seen.length = 0;
  const rOk = await flushReports(async (action, data) => { seen.push([action, data.id]); return { status: 200 }; }, s);
  assert.deepEqual(rOk, { sent: 2, left: 0 });
  assert.deepEqual(seen, [['report', ai.id], ['problemReport', pr.id]]);
  assert.equal(wasSent(ai.id, s), true);
  assert.equal(wasSent(pr.id, s), true);

  const combined = await fetchOwnerReports(async () => ({ status: 200, body: { reports: [{ id: 'a1' }], problemReports: [{ id: 'p1', text: 'Bug' }] } }));
  assert.equal(combined.length, 2);
  assert.equal(combined.find(x => x.id === 'p1').kind, 'problem');

  deleteAllReports(s);
  assert.equal(listProblemReports(s).length, 0);
  assert.equal(queued(s).length, 0);
});

test('setReportEndpoint supports HTTPS worker endpoints as well as Apps Script /exec', async () => {
  setFreeProxy('');
  assert.equal(setReportEndpoint('http://insecure.example/report'), false);
  assert.equal(reportsConfigured(), false);
  assert.equal(setReportEndpoint('https://prvlar-reports.example.workers.dev'), true);
  assert.equal(reportsConfigured(), true);
  let calledUrl = '';
  const res = await proxyAction('problemReport', 'device-00000000-0000-4000-8000-000000000000', { id: 'w1', text: 'hi' }, {
    fetchImpl: async u => { calledUrl = u; return new Response(JSON.stringify({ status: 200, body: { ok: true } }), { status: 200 }); }
  });
  assert.equal(res.status, 200);
  assert.equal(calledUrl, 'https://prvlar-reports.example.workers.dev');
  setReportEndpoint('');
});

test('electron external() allows GitHub issues and mailto to PUBLIC_REPORT_EMAIL', () => {
  const mainCjs = readRepoFile('electron/main.cjs');
  assert.match(mainCjs, /vanshbahamanwa021430-byte\\\/Prvlar\\\/issues\\\/new/);
  assert.match(mainCjs, /mailto:vanshbahamanwa021430@gmail\\\.com|mailto:vanshbahamanwa021430@gmail\.com/);
});

test('proxyAction does not leak FREE.token to a distinct REPORT_ENDPOINT, and sends it when endpoints match', async () => {
  const dev = 'device-00000000-0000-4000-8000-000000000000';
  const bodies = [];
  const fakeFetch = async (_u, init) => {
    bodies.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ status: 200, body: { ok: true } }), { status: 200 });
  };
  setFreeProxy('https://free-proxy.example.com', 'secret-app-token');
  setReportEndpoint('https://separate-reports.example.com');
  await proxyAction('problemReport', dev, { id: 'p1', text: 'hi' }, { fetchImpl: fakeFetch });
  assert.equal(bodies[0].token, '');

  setReportEndpoint('https://free-proxy.example.com');
  await proxyAction('problemReport', dev, { id: 'p2', text: 'hi' }, { fetchImpl: fakeFetch });
  assert.equal(bodies[1].token, 'secret-app-token');

  setReportEndpoint('');
  await proxyAction('problemReport', dev, { id: 'p3', text: 'hi' }, { fetchImpl: fakeFetch });
  assert.equal(bodies[2].token, 'secret-app-token');

  setFreeProxy('');
  setReportEndpoint('');
});

test('Code.gs cleanContact_ neutralizes leading spreadsheet formula prefixes', () => {
  const code = readRepoFile('proxy/apps-script/Code.gs');
  const rows = [];
  const sandbox = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => k === 'APP_TOKEN' ? 'tok1' : '', setProperty() {} }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    SpreadsheetApp: { create: () => ({ getId: () => 'sid', getSheetByName: () => null, insertSheet: () => ({ appendRow: r => rows.push(r), getLastRow: () => 1, getRange: () => ({ getValues: () => [['id']] }) }) }) },
    MailApp: { sendEmail() {} },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ setMimeType: () => ({ text: t }) }) },
    Utilities: { DigestAlgorithm: { SHA_256: 1 }, computeDigest: () => [1, 2, 3, 4], formatDate: () => '2026-12-29' }
  };
  vm.runInNewContext(code, sandbox);
  for (const val of ['=SUM(A1)', '+1234567890', '-1234', '@user', '  =HYPERLINK("http://x")']) {
    assert.equal(sandbox.cleanContact_(val)[0], "'", `expected leading apostrophe for ${val}`);
  }
  assert.equal(sandbox.cleanContact_('student@example.com'), 'student@example.com');
  const res = JSON.parse(sandbox.doPost({ postData: { contents: JSON.stringify({
    action: 'problemReport', token: '', eligible: true, device: 'device-00000000-0000-4000-8000-000000000000',
    data: { id: 'pf-1', kind: 'user', version: '0.10.0', platform: 'web', text: 'Formula test', contact: '=CMD|calc!A0' }
  }) } }).text);
  assert.equal(res.status, 200);
  assert.equal(rows[1][10], "'=CMD|calc!A0");
});

test('rpSend only treats repWasSent(entry.id) as sent and keeps the form when refused with res.left === 0', () => {
  const mainJs = readRepoFile('src/ui/actions.js');
  const start = mainJs.indexOf('async rpSend() {');
  assert.ok(start > 0);
  const body = mainJs.slice(start, mainJs.indexOf('\n  rpIssue()', start));
  assert.match(body, /if \(repWasSent\(entry\.id\)\)/);
  assert.doesNotMatch(body, /if \(!res\.left \|\| repWasSent\(entry\.id\)\)/);
  assert.match(body, /else if \(!res\.left\)/);

  // Execute the extracted branching logic against all 3 outcomes: sent, refused (left=0), queued (left=1)
  const branchMatch = body.match(/if \(repWasSent\(entry\.id\)\) \{[\s\S]*?(?=\n    render\(\);)/);
  assert.ok(branchMatch);
  const runOutcome = (sent, left) => {
    const state = { reportForm: { text: 'My bug report', diag: true, shot: '' }, reportSent: '', reportSentTone: '' };
    const fn = new Function('state', 'entry', 'res', 'repWasSent', 'reportsConfigured', 'navigator', branchMatch[0]);
    fn(state, { id: 'pr-x' }, { sent: sent ? 1 : 0, left }, () => sent, () => true, { onLine: true });
    return state;
  };
  const ok = runOutcome(true, 0);
  assert.equal(ok.reportSentTone, 'ok');
  assert.equal(ok.reportForm.text, '');

  const refused = runOutcome(false, 0);
  assert.equal(refused.reportSentTone, 'warn');
  assert.equal(refused.reportForm.text, 'My bug report');
  assert.match(refused.reportSent, /Email developer|Open GitHub issue|Copy report/);

  const queuedRes = runOutcome(false, 1);
  assert.equal(queuedRes.reportSentTone, 'warn');
  assert.equal(queuedRes.reportForm.text, 'My bug report');
  assert.match(queuedRes.reportSent, /Saved on this device/);
});

