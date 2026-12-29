// 0.9.10: keep focused inputs above the on-screen keyboard (Android edge-to-edge does not shrink the WebView).
// Sets --kb (px of keyboard covering the layout viewport); fixed bottom sheets/bars use bottom: var(--kb).
export function overlap({ innerHeight, vvHeight, vvTop = 0, nativeKb = 0, baseHeight = innerHeight }) {
  const fromVV = Math.max(0, Math.round(innerHeight - (vvHeight ?? innerHeight) - vvTop));
  const shrunk = Math.max(0, baseHeight - innerHeight);               // the WebView already resized (adjustResize)
  const fromNative = Math.max(0, Math.round(nativeKb - shrunk));
  const v = Math.max(fromVV, fromNative);
  return v > 60 ? v : 0;                                               // ignore toolbars / rounding
}
export function keyboardState({ innerHeight, vvHeight, vvTop = 0, nativeKb = 0, baseHeight = innerHeight, inputFocused = false, narrow = false }) {
  const kb = overlap({ innerHeight, vvHeight, vvTop, nativeKb, baseHeight });
  const shrunk = Math.max(0, baseHeight - innerHeight);
  const open = kb > 0 || nativeKb > 60 || shrunk > 60 || (narrow && inputFocused);
  return { kb, open };
}
const NON_TEXT_INPUT = /^(button|checkbox|radio|file|submit|reset|image|color|range|hidden)$/i;
function isEditable(el) {
  if (!el) return false;
  const tag = String(el.tagName || '').toUpperCase();
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') return !NON_TEXT_INPUT.test(String(el.type || 'text'));
  return el.getAttribute?.('contenteditable') === 'true' || el.isContentEditable === true;
}
export function setupKeyboard({ win = globalThis.window, doc = globalThis.document, native = null } = {}) {
  if (!win || !doc) return () => {};
  const root = doc.documentElement, base = { h: win.innerHeight }; let nativeKb = 0, wasOpen = false, focusTimer = 0;
  const isNarrow = () => (win.matchMedia ? win.matchMedia('(max-width: 759px)').matches : Number(win.innerWidth || 0) < 760);
  const reveal = () => {
    const el = doc.activeElement;
    if (el && (isEditable(el) || String(el.tagName || '').toUpperCase() === 'SELECT')) {
      setTimeout(() => { try { el.scrollIntoView({ block: 'center', behavior: 'auto' }); } catch { /* old WebView */ } }, 60);
    }
  };
  const apply = () => {
    const vv = win.visualViewport;
    const { kb, open } = keyboardState({
      innerHeight: win.innerHeight,
      vvHeight: vv?.height,
      vvTop: vv?.offsetTop || 0,
      nativeKb,
      baseHeight: base.h,
      inputFocused: isEditable(doc.activeElement),
      narrow: isNarrow(),
    });
    root.style.setProperty('--kb', kb + 'px');
    root.classList.toggle('kb-open', open);
    if (open && !wasOpen) reveal();
    wasOpen = open;
  };
  win.visualViewport?.addEventListener('resize', apply); win.visualViewport?.addEventListener('scroll', apply);
  win.addEventListener?.('resize', apply);
  win.addEventListener?.('orientationchange', () => { setTimeout(() => { base.h = win.innerHeight; apply(); }, 400); });
  doc.addEventListener?.('focusin', e => { if (!isEditable(e.target)) return; clearTimeout(focusTimer); apply(); setTimeout(reveal, 320); });
  doc.addEventListener?.('focusout', () => { clearTimeout(focusTimer); focusTimer = setTimeout(apply, 80); });
  if (native) {
    native.addListener?.('keyboardWillShow', i => { nativeKb = Number(i?.keyboardHeight) || 0; apply(); });
    native.addListener?.('keyboardDidShow', i => { nativeKb = Number(i?.keyboardHeight) || nativeKb; apply(); });
    native.addListener?.('keyboardWillHide', () => { nativeKb = 0; apply(); });
  }
  apply(); return apply;
}
