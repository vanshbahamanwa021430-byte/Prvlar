// Reminders: exam countdowns, to-do due dates, a daily study reminder and the focus timer's end of block.
// Android/iOS: @capacitor/local-notifications, so reminders arrive even when the app is closed.
// Browser/Windows: the Notification API while the app is open (if allowed), otherwise nothing; the app still works.
import { isNative } from './platform.js';

// Capacitor plugins are Proxies: any property (including 'then') looks like a native method, so the plugin must
// never be returned from an async function or awaited directly. loadPlugin() resolves to a plain { n } box instead.
let plugin = null;
export async function loadPlugin(isNat = isNative, load = () => import('@capacitor/local-notifications')) {
  if (!isNat()) return { n: null };
  if (plugin === null) { try { const m = await load(); plugin = { n: m.LocalNotifications || null }; } catch { plugin = { n: null }; } }
  return plugin;
}
export function _resetPlugin() { plugin = null; }

// Notification ids must be 32-bit integers: hash the item id (focus timer uses a fixed id).
export const FOCUS_ID = 7001;
export function notifId(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return 10000 + (Math.abs(h) % 2000000000); }

// Android Doze & Battery Optimization notice (Milestone 0.4): Prvlar intentionally avoids alarm-clock USE_EXACT_ALARM.
export const DOZE_DELAY_NOTICE = 'Android Doze and battery saver may delay background reminders by a few minutes to save battery.';

export async function permission(isNat = isNative, load) {
  const { n } = await (load ? loadPlugin(isNat, load) : loadPlugin(isNat));
  if (n) { try { return (await n.checkPermissions()).display; } catch { return 'denied'; } }
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission === 'default' ? 'prompt' : Notification.permission;
}
export async function askPermission() {
  const { n } = await loadPlugin();
  if (n) { try { return (await n.requestPermissions()).display; } catch { return 'denied'; } }
  if (typeof Notification === 'undefined') return 'unsupported';
  try { return await Notification.requestPermission(); } catch { return 'denied'; }
}

// Legacy exact-alarm status helper (Android 12/12L maxSdkVersion=32 only; USE_EXACT_ALARM is NOT used on Android 13+).
// Returns 'granted', 'denied' or 'unsupported' (browser, iOS, Android 13+ without USE_EXACT_ALARM).
export function exactStatus(res) { const v = res && (res.exact_alarm || res.exactAlarm); return v === 'granted' ? 'granted' : v ? 'denied' : 'unsupported'; }
export async function exactAlarm() {
  const { n } = await loadPlugin();
  if (!n || typeof n.checkExactNotificationSetting !== 'function') return 'unsupported';
  try { return exactStatus(await n.checkExactNotificationSetting()); } catch { return 'unsupported'; }
}
export async function askExactAlarm() {
  const { n } = await loadPlugin();
  if (!n || typeof n.changeExactNotificationSetting !== 'function') return 'unsupported';
  try { return exactStatus(await n.changeExactNotificationSetting()); } catch { return exactAlarm(); }
}

// Web fallback: timers that fire while the page is open.
const webTimers = new Map();
function webSchedule(list) {
  for (const t of webTimers.values()) clearTimeout(t);
  webTimers.clear();
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const now = Date.now();
  for (const r of list) {
    const ms = r.at - now;
    if (ms <= 0 || ms > 2147483000) continue;      // setTimeout limit (about 24 days)
    webTimers.set(r.id, setTimeout(() => { try { new Notification(r.title, { body: r.body, icon: './icons/icon-192.png', tag: String(r.id) }); } catch { /* ignore */ } }, ms));
  }
}

// Replaces every planner/daily reminder with `list`: [{ id, title, body, at }] plus an optional daily repeat { hour, minute }.
export async function scheduleReminders(list, daily) {
  const { n } = await loadPlugin();
  const future = list.filter(r => r.at > Date.now() + 5000).slice(0, 60);
  if (n) {
    try {
      const { notifications } = await n.getPending();
      const old = notifications.filter(x => x.id !== FOCUS_ID).map(x => ({ id: x.id }));
      if (old.length) await n.cancel({ notifications: old });
      if ((await n.checkPermissions()).display !== 'granted') return false;
      const items = future.map(r => ({ id: notifId(r.id), title: r.title, body: r.body, schedule: { at: new Date(r.at), allowWhileIdle: true } }));
      if (daily) items.push({ id: notifId('daily'), title: daily.title, body: daily.body, schedule: { on: { hour: daily.hour, minute: daily.minute }, allowWhileIdle: true } });
      if (items.length) await n.schedule({ notifications: items });
      return true;
    } catch { return false; }
  }
  webSchedule(future);
  return typeof Notification !== 'undefined' && Notification.permission === 'granted';
}

// The focus timer's "time's up" notice, for when the app is in the background or closed.
export async function scheduleFocusEnd(at, title, body) {
  const { n } = await loadPlugin();
  if (!n) return;
  try {
    await n.cancel({ notifications: [{ id: FOCUS_ID }] });
    if (at && (await n.checkPermissions()).display === 'granted') await n.schedule({ notifications: [{ id: FOCUS_ID, title, body, schedule: { at: new Date(at), allowWhileIdle: true } }] });
  } catch { /* plugin missing */ }
}
export const cancelFocusEnd = () => scheduleFocusEnd(0);

// A notice shown right now (web: only if allowed and the page is hidden; native apps show the in-app message instead).
export function notifyNow(title, body) {
  try { if (!isNative() && typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.hidden) new Notification(title, { body, icon: './icons/icon-192.png' }); } catch { /* ignore */ }
}
