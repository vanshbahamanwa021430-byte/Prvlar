import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const r = p => new URL(p, import.meta.url);

test('Milestone 0.4 — package.json pins @capacitor-community/text-to-speech to 6.1.0 for Cap 7 and docs/DEPENDENCY_NOTES.md records 8.0.2 deferral', () => {
  const pkg = JSON.parse(readFileSync(r('../package.json'), 'utf8'));
  assert.equal(pkg.dependencies['@capacitor/core'], '^7.0.0');
  assert.equal(
    pkg.dependencies['@capacitor-community/text-to-speech'],
    '6.1.0',
    'must pin @capacitor-community/text-to-speech to 6.1.0 on Capacitor 7 (never 8.0.2)'
  );
  assert.ok(existsSync(r('../docs/DEPENDENCY_NOTES.md')), 'docs/DEPENDENCY_NOTES.md must exist');
  const notes = readFileSync(r('../docs/DEPENDENCY_NOTES.md'), 'utf8');
  assert.match(notes, /@capacitor-community\/text-to-speech/);
  assert.match(notes, /6\.1\.0/);
  assert.match(notes, /8\.0\.2/);
  assert.match(notes, /Capacitor 8/i);
});

test('Milestone 0.4 — speech.js checks isLanguageSupported for hi-IN, cleans up via stop(), and falls back to Web Speech', async () => {
  const speech = await import('../src/speech.js');
  assert.equal(typeof speech.detectSpeechLang, 'function');
  assert.equal(typeof speech.resolveNativeLang, 'function');

  // Auto-detects Hindi Devanagari text -> hi-IN
  assert.equal(speech.detectSpeechLang('बल और गति के नियम', '', 'en-US'), 'hi-IN');
  assert.equal(speech.detectSpeechLang('Newton laws of motion', '', 'en-IN'), 'en-IN');
  assert.equal(speech.detectSpeechLang('Newton laws', 'hi-IN', 'en-US'), 'hi-IN');

  // Checks isLanguageSupported({ lang: 'hi-IN' }) and falls back cleanly when hi-IN pack is absent
  const checkedLangs = [];
  const chosenSupported = await speech.resolveNativeLang({
    isLanguageSupported: async ({ lang }) => { checkedLangs.push(lang); return { supported: lang === 'hi-IN' }; }
  }, 'hi-IN');
  assert.equal(chosenSupported, 'hi-IN');
  assert.ok(checkedLangs.includes('hi-IN'));

  const chosenFallback = await speech.resolveNativeLang({
    isLanguageSupported: async ({ lang }) => ({ supported: lang === 'en-US' })
  }, 'hi-IN');
  assert.equal(chosenFallback, 'en-US');

  // Native speak + stop() cleanup via injected runtime
  const calls = [];
  const mockTts = {
    isLanguageSupported: async ({ lang }) => { calls.push(['check', lang]); return { supported: true }; },
    speak: async opts => { calls.push(['speak', opts.lang, opts.text]); },
    stop: async () => { calls.push(['stop']); }
  };
  let ended = 0;
  await speech.speak(
    'नमस्ते छात्रों। यह दूसरा वाक्य है।',
    { rate: 1.1 },
    () => { ended++; },
    { isNative: () => true, loadTts: async () => ({ TextToSpeech: mockTts }), webSynth: () => null }
  );
  assert.equal(ended, 1);
  assert.ok(calls.some(c => c[0] === 'stop'), 'stopSpeaking() runs before starting new utterance');
  assert.ok(calls.some(c => c[0] === 'check' && c[1] === 'hi-IN'), 'checks hi-IN language support');
  assert.ok(calls.some(c => c[0] === 'speak' && c[1] === 'hi-IN'), 'speaks chunks with hi-IN');

  // Graceful fallback to Web Speech when native TTS throws (e.g. missing engine on custom ROM)
  const webSpoken = [];
  let webCancelled = 0;
  class FakeUtterance {
    constructor(t) { this.text = t; this.rate = 1; this.lang = ''; }
  }
  const fakeSynth = {
    cancel: () => { webCancelled++; },
    speak: u => { webSpoken.push([u.lang, u.text]); if (u.onend) u.onend(); }
  };
  await speech.speak(
    'Fallback to Web Speech works.',
    { lang: 'en-IN', rate: 1 },
    () => {},
    {
      isNative: () => true,
      loadTts: async () => ({
        TextToSpeech: {
          isLanguageSupported: async () => ({ supported: true }),
          speak: async () => { throw new Error('Engine unavailable'); },
          stop: async () => {}
        }
      }),
      webSynth: () => ({ synth: fakeSynth, Utterance: FakeUtterance })
    }
  );
  assert.equal(webSpoken.length, 1);
  assert.equal(webSpoken[0][0], 'en-IN');

  await speech.stopSpeaking({
    isNative: () => true,
    loadTts: async () => ({ TextToSpeech: mockTts }),
    webSynth: () => ({ synth: fakeSynth, Utterance: FakeUtterance })
  });
  assert.ok(webCancelled >= 1, 'stopSpeaking cancels Web Speech if present');
});

test('Milestone 0.4 — LocalNotifications proxy is never awaited directly, USE_EXACT_ALARM is absent, and Android Doze delay notice is shown', async () => {
  const notify = await import('../src/notify.js');
  assert.equal(typeof notify.DOZE_DELAY_NOTICE, 'string');
  assert.match(notify.DOZE_DELAY_NOTICE, /Doze|battery/i);

  // Proxy trap: awaiting the Capacitor plugin proxy directly triggers .then() and throws on Android
  let thenAccessed = 0;
  const strictProxy = new Proxy({}, {
    get(_, prop) {
      if (prop === 'then') {
        thenAccessed++;
        throw new Error('LocalNotifications.then() must never be accessed or awaited');
      }
      if (prop === 'checkPermissions') return async () => { throw new Error('permission check failed'); };
      if (prop === 'getPending') return async () => ({ notifications: [] });
      if (prop === 'schedule') return async () => {};
      if (prop === 'cancel') return async () => {};
      return undefined;
    }
  });

  notify._resetPlugin();
  const box = await notify.loadPlugin(() => true, async () => ({ LocalNotifications: strictProxy }));
  assert.equal(thenAccessed, 0, 'loadPlugin must wrap proxy in { n } without touching .then');
  assert.ok(box.n);

  // Failed permission check must resolve cleanly ('denied') and never throw or block startup
  const perm = await notify.permission(() => true, async () => ({ LocalNotifications: strictProxy }));
  assert.equal(perm, 'denied');
  assert.equal(thenAccessed, 0);

  // native-assets.mjs must NOT inject USE_EXACT_ALARM
  const nativeAssets = readFileSync(r('../scripts/native-assets.mjs'), 'utf8');
  assert.doesNotMatch(nativeAssets, /android\.permission\.USE_EXACT_ALARM/, 'must NOT declare USE_EXACT_ALARM');

  // Settings & Planner Reminders UI include the Android Doze delay notice
  const mainSrc = readFileSync(r('../src/main.js'), 'utf8');
  assert.match(mainSrc, /DOZE_DELAY_NOTICE/);
});
