// Read aloud. Android/iOS app: the phone's own text-to-speech engine (@capacitor-community/text-to-speech@6.1.0),
// because Android WebView often lacks Web Speech voices. Browsers, Windows, and fallback ROMs: the Web Speech API.
import { isNative } from './platform.js';

let token = 0;
const defaultWebSynth = () => (globalThis.speechSynthesis && globalThis.SpeechSynthesisUtterance)
  ? { synth: globalThis.speechSynthesis, Utterance: globalThis.SpeechSynthesisUtterance }
  : null;
const defaultLoadTts = () => import('@capacitor-community/text-to-speech');

export const speechSupported = () => isNative() || !!defaultWebSynth();

// Auto-detects Hindi Devanagari script ('hi-IN') when no explicit lang override is provided.
const DEVANAGARI_RE = /[\u0900-\u097F]/;
export function detectSpeechLang(text, preferredLang = '', navLang = globalThis.navigator?.language || 'en-US') {
  const explicit = String(preferredLang || '').trim();
  if (explicit) return explicit;
  if (DEVANAGARI_RE.test(String(text || ''))) return 'hi-IN';
  return String(navLang || 'en-US').trim() || 'en-US';
}

// Probes TextToSpeech.isLanguageSupported({ lang }) across safe fallbacks (e.g. 'hi-IN' -> 'hi' -> 'en-IN' -> 'en-US').
export async function resolveNativeLang(ttsPlugin, requestedLang = 'en-US') {
  const req = String(requestedLang || 'en-US').trim() || 'en-US';
  if (!ttsPlugin || typeof ttsPlugin.isLanguageSupported !== 'function') return req;
  const base = req.split('-')[0];
  const candidates = [...new Set([req, base, 'en-IN', 'en-US'].filter(Boolean))];
  for (const lang of candidates) {
    try {
      const res = await ttsPlugin.isLanguageSupported({ lang });
      if (!res || res.supported !== false) return lang;
    } catch {
      return req;
    }
  }
  return 'en-US';
}

// Speaks in sentence-sized pieces (long utterances get cut off on some engines). onEnd runs when done or stopped.
export function chunks(text, max = 220) {
  const parts = String(text || '').replace(/\s+/g, ' ').trim().match(/[^.!?;:]+[.!?;:]*\s*/g) || [];
  const out = [];
  let cur = '';
  for (const p of parts) {
    if ((cur + p).length > max && cur) { out.push(cur.trim()); cur = ''; }
    if (p.length > max) { for (let i = 0; i < p.length; i += max) out.push(p.slice(i, i + max).trim()); continue; }
    cur += p;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter(Boolean);
}

async function speakViaWeb(list, language, rate, myToken, webObj) {
  for (const t of list) {
    if (myToken !== token) break;
    await new Promise(res => {
      const u = new webObj.Utterance(t);
      u.rate = rate;
      u.lang = language;
      u.onend = u.onerror = () => res();
      webObj.synth.speak(u);
    });
  }
}

export async function speak(text, { rate = 1, lang = '' } = {}, onEnd = () => {}, deps = {}) {
  const isNat = deps.isNative || isNative;
  const loadTts = deps.loadTts || defaultLoadTts;
  const getWeb = deps.webSynth || defaultWebSynth;

  await stopSpeaking(deps);
  const my = ++token, list = chunks(text);
  const language = detectSpeechLang(text, lang);
  try {
    if (!list.length) return;
    if (isNat()) {
      try {
        const { TextToSpeech } = await loadTts();
        const resolvedLang = await resolveNativeLang(TextToSpeech, language);
        for (const t of list) {
          if (my !== token) break;
          await TextToSpeech.speak({ text: t, lang: resolvedLang, rate, pitch: 1, volume: 1, category: 'playback' });
        }
        return;
      } catch (nativeErr) {
        const w = getWeb();
        if (w) { await speakViaWeb(list, language, rate, my, w); return; }
        throw nativeErr;
      }
    }
    const w = getWeb();
    if (w) {
      await speakViaWeb(list, language, rate, my, w);
    } else {
      throw Error('Read aloud is not available on this device.');
    }
  } finally {
    if (my === token) onEnd();
  }
}

export async function stopSpeaking(deps = {}) {
  const isNat = deps.isNative || isNative;
  const loadTts = deps.loadTts || defaultLoadTts;
  const getWeb = deps.webSynth || defaultWebSynth;

  token++;
  try {
    if (isNat()) {
      const { TextToSpeech } = await loadTts();
      await TextToSpeech.stop();
    }
  } catch { /* nothing native to stop */ }
  try {
    const w = getWeb();
    if (w?.synth) w.synth.cancel();
  } catch { /* nothing web to stop */ }
}
