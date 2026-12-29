// In-app gliding Lumina Orb guide overlay controller (DOM-only, zero native overlay permissions).
import { smartyAvatarSVG } from '../core/icons.js';
import {
  GUIDE_MAX_STEPS,
  extractVisibleUiTree,
  findGuideTarget,
  planNextUiStep,
  requiresHitlConfirmation
} from '../ai/guide.js';

const esc = v => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, c => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

const ORB_SIZE = 44;
const BUBBLE_W = 296;
const MARGIN = 12;

function getWin() {
  return typeof globalThis !== 'undefined' && globalThis.window ? globalThis.window : null;
}

function readKeyboardInset(win) {
  if (!win || !win.document || !win.document.documentElement || typeof win.getComputedStyle !== 'function') return 0;
  try {
    const raw = win.getComputedStyle(win.document.documentElement).getPropertyValue('--kb');
    const n = parseFloat(String(raw || '').trim());
    return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
  } catch {
    return 0;
  }
}

function clamp(v, min, max) {
  if (max < min) return min;
  return Math.max(min, Math.min(max, v));
}

function computePositions(bounds, win) {
  const vw = win && Number(win.innerWidth) > 0 ? Number(win.innerWidth) : 390;
  const vh = win && Number(win.innerHeight) > 0 ? Number(win.innerHeight) : 844;
  const kb = readKeyboardInset(win);
  const safeBottom = vh - kb - MARGIN;

  let orbX = vw - ORB_SIZE - MARGIN;
  let orbY = safeBottom - ORB_SIZE - 140;

  if (Array.isArray(bounds) && bounds.length === 4) {
    const l = bounds[0];
    const t = bounds[1];
    const r = bounds[2];
    const b = bounds[3];
    const cy = Math.round((t + b) / 2 - ORB_SIZE / 2);
    if (r + MARGIN + ORB_SIZE <= vw - MARGIN) {
      orbX = r + MARGIN;
      orbY = cy;
    } else if (l - MARGIN - ORB_SIZE >= MARGIN) {
      orbX = l - MARGIN - ORB_SIZE;
      orbY = cy;
    } else {
      orbX = Math.round((l + r) / 2 - ORB_SIZE / 2);
      orbY = t - ORB_SIZE - MARGIN >= MARGIN ? t - ORB_SIZE - MARGIN : b + MARGIN;
    }
  }

  orbX = clamp(Math.round(orbX), MARGIN, vw - ORB_SIZE - MARGIN);
  orbY = clamp(Math.round(orbY), MARGIN, safeBottom - ORB_SIZE);

  const bubbleW = Math.min(BUBBLE_W, Math.max(200, vw - MARGIN * 2));
  let bubbleX = orbX + ORB_SIZE + 8;
  if (bubbleX + bubbleW > vw - MARGIN) bubbleX = orbX - bubbleW - 8;
  if (bubbleX < MARGIN) bubbleX = clamp(Math.round((vw - bubbleW) / 2), MARGIN, vw - bubbleW - MARGIN);

  let bubbleY = orbY;
  const estBubbleH = 160;
  if (Array.isArray(bounds) && bounds.length === 4) {
    const below = bounds[3] + MARGIN;
    const above = bounds[1] - estBubbleH - MARGIN;
    if (below + estBubbleH <= safeBottom) {
      bubbleY = below;
    } else if (above >= MARGIN) {
      bubbleY = above;
    }
  }
  bubbleY = clamp(Math.round(bubbleY), MARGIN, safeBottom - estBubbleH);

  return { orbX, orbY, bubbleX, bubbleY, bubbleW };
}

function isSafeExecutionTarget(el) {
  if (!el) return false;
  if (typeof el.closest === 'function' && el.closest('.sm-guide-layer')) return false;
  const id = String(el.id || '');
  if (/^(apikey|kh-key)$/i.test(id)) return false;
  const tag = String(el.tagName || '').toLowerCase();
  const type = String(el.type || '').toLowerCase();
  if (tag === 'input' && (type === 'password' || type === 'hidden')) return false;
  const ac = typeof el.getAttribute === 'function' ? String(el.getAttribute('autocomplete') || '').toLowerCase() : '';
  if (ac === 'current-password' || ac === 'new-password') return false;
  if (el.dataset && el.dataset.secret) return false;
  return true;
}

function boundsEqual(a, b) {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== 4 || b.length !== 4) return false;
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
}

function uiTreeSignature(elements) {
  if (!Array.isArray(elements)) return '';
  return elements.map(e => (
    `${e.id}|${e.role}|${e.text}|${e.viewId}|${e.destructive ? 1 : 0}|${Array.isArray(e.bounds) ? e.bounds.join(',') : ''}`
  )).join(';');
}

export function createGuideController({ getRoot, getView, getAi, onRender } = {}) {
  const state = {
    active: false,
    goal: '',
    mode: 'guide',
    step: null,
    stepCount: 0,
    history: [],
    busy: false,
    pendingHitl: null,
    error: '',
    done: false,
    orbState: 'idle',
    maxSteps: GUIDE_MAX_STEPS
  };

  let runToken = 0;
  let observer = null;
  let debounceTimer = null;
  let hashHandler = null;
  let lastView = '';
  let lastTreeSig = '';
  let suppressWatch = false;
  let pendingAutoContinue = false;

  function notify() {
    if (typeof onRender !== 'function') return;
    suppressWatch = true;
    try {
      onRender();
    } finally {
      if (observer && typeof observer.takeRecords === 'function') {
        observer.takeRecords();
      }
      suppressWatch = false;
    }
  }

  function detachWatchers() {
    pendingAutoContinue = false;
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    const win = getWin();
    if (win && hashHandler && typeof win.removeEventListener === 'function') {
      win.removeEventListener('hashchange', hashHandler);
      hashHandler = null;
    }
  }

  function attachWatchers() {
    detachWatchers();
    const win = getWin();
    const root = typeof getRoot === 'function' ? getRoot() : null;
    if (win && typeof win.addEventListener === 'function') {
      hashHandler = () => { onDomUpdated(); };
      win.addEventListener('hashchange', hashHandler);
    }
    if (win && typeof win.MutationObserver === 'function' && root && root.nodeType === 1) {
      observer = new win.MutationObserver(mutations => {
        if (suppressWatch || state.busy) return;
        const onlyOverlay = mutations.every(m => {
          const t = m && m.target;
          return t && typeof t.closest === 'function' && Boolean(t.closest('.sm-guide-layer'));
        });
        if (!onlyOverlay) onDomUpdated();
      });
      observer.observe(root, { childList: true, subtree: true, attributes: false });
    }
  }

  function executeStepOnDom(step) {
    const win = getWin();
    if (step.action === 'SCROLL_DOWN') {
      if (win && typeof win.scrollBy === 'function') {
        win.scrollBy({ top: Math.round((Number(win.innerHeight) || 600) * 0.65), behavior: 'smooth' });
      }
      return true;
    }
    const root = typeof getRoot === 'function' ? getRoot() : null;
    const hit = findGuideTarget(root, step.target_id, win);
    if (!hit || !isSafeExecutionTarget(hit.el)) return false;
    const el = hit.el;
    if (typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    if (step.action === 'CLICK') {
      if (typeof el.click === 'function') el.click();
      return true;
    }
    if (step.action === 'TYPE') {
      el.value = step.input_text;
      if (typeof el.dispatchEvent === 'function' && typeof globalThis.Event === 'function') {
        el.dispatchEvent(new globalThis.Event('input', { bubbles: true }));
        el.dispatchEvent(new globalThis.Event('change', { bubbles: true }));
      }
      return true;
    }
    return false;
  }

  function recordHistory(step, view) {
    state.history.push({
      step: state.stepCount,
      view: String(view || ''),
      action: step.action,
      target_id: step.target_id,
      instruction_text: step.instruction_text
    });
  }

  function targetLabelFor(step, root, win) {
    const hit = findGuideTarget(root, step.target_id, win);
    if (hit && hit.item && hit.item.text) return hit.item.text;
    return step.target_id || 'this control';
  }

  function handleStepBehavior(step, root, win) {
    if (step.action === 'DONE') {
      state.done = true;
      state.orbState = 'done';
      state.pendingHitl = null;
      detachWatchers();
      return;
    }

    if (state.mode === 'auto') {
      if (step.action === 'SCROLL_DOWN') {
        state.orbState = 'pointing';
        if (executeStepOnDom(step)) {
          pendingAutoContinue = true;
          onDomUpdated();
        }
        return;
      }
      if ((step.action === 'CLICK' || step.action === 'TYPE') && step.target_id) {
        const hit = findGuideTarget(root, step.target_id, win);
        const needsHitl = step.hitlRequired || (hit ? requiresHitlConfirmation(hit.item, step.action) : true);
        if (needsHitl) {
          state.pendingHitl = {
            step,
            label: targetLabelFor(step, root, win)
          };
          state.orbState = 'pointing';
          return;
        }
        state.orbState = 'pointing';
        if (executeStepOnDom(step)) {
          pendingAutoContinue = true;
          onDomUpdated();
        }
        return;
      }
    }

    state.orbState = 'pointing';
  }

  async function advance() {
    if (!state.active || state.done || state.busy || state.pendingHitl) return;
    if (state.stepCount >= GUIDE_MAX_STEPS) {
      state.step = {
        instruction_text: 'Reached the 12-step guidance limit. Let me know if you want to continue.',
        target_id: null,
        target_bounds: null,
        action: 'DONE',
        input_text: '',
        hitlRequired: false
      };
      state.done = true;
      state.orbState = 'done';
      detachWatchers();
      notify();
      return;
    }

    const token = runToken;
    const win = getWin();
    const root = typeof getRoot === 'function' ? getRoot() : null;
    const view = typeof getView === 'function' ? String(getView() || '') : '';
    const elements = extractVisibleUiTree(root, win);

    state.busy = true;
    state.error = '';
    state.orbState = 'thinking';
    notify();

    try {
      const step = await planNextUiStep({
        goal: state.goal,
        currentView: view,
        elements,
        history: state.history,
        ai: typeof getAi === 'function' ? getAi() : null
      });
      if (token !== runToken || !state.active) return;

      state.busy = false;
      state.step = step;
      state.stepCount += 1;
      lastView = view;
      lastTreeSig = uiTreeSignature(elements);
      recordHistory(step, view);
      handleStepBehavior(step, root, win);
      notify();
    } catch (e) {
      if (token !== runToken || !state.active) return;
      state.busy = false;
      state.orbState = 'idle';
      state.error = String((e && e.message) || 'Could not plan the next step.');
      notify();
    }
  }

  async function start(goal, mode = state.mode) {
    const clean = String(goal || '').trim();
    if (!clean) return;
    runToken += 1;
    state.active = true;
    state.goal = clean;
    state.mode = mode === 'auto' ? 'auto' : 'guide';
    state.step = null;
    state.stepCount = 0;
    state.history = [];
    state.busy = false;
    state.pendingHitl = null;
    state.error = '';
    state.done = false;
    state.orbState = 'thinking';
    lastView = typeof getView === 'function' ? String(getView() || '') : '';
    lastTreeSig = '';
    pendingAutoContinue = false;
    attachWatchers();
    notify();
    await advance();
  }

  function stop() {
    runToken += 1;
    detachWatchers();
    state.active = false;
    state.busy = false;
    state.pendingHitl = null;
    state.step = null;
    state.error = '';
    state.done = false;
    state.orbState = 'idle';
    lastTreeSig = '';
    notify();
  }

  function setMode(mode) {
    state.mode = mode === 'auto' ? 'auto' : 'guide';
    if (state.mode === 'guide') {
      state.pendingHitl = null;
      pendingAutoContinue = false;
    } else if (state.active && state.step && !state.busy && !state.done && !state.pendingHitl) {
      const win = getWin();
      const root = typeof getRoot === 'function' ? getRoot() : null;
      handleStepBehavior(state.step, root, win);
    }
    notify();
  }

  function confirmHitl() {
    if (!state.pendingHitl) return false;
    const step = state.pendingHitl.step;
    state.pendingHitl = null;
    const ok = executeStepOnDom(step);
    if (ok && state.active && !state.done) {
      pendingAutoContinue = true;
      onDomUpdated();
    }
    notify();
    return ok;
  }

  function onDomUpdated() {
    if (!state.active || state.done || state.pendingHitl) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      if (!state.active || state.done || state.busy || state.pendingHitl) return;
      const forceContinue = pendingAutoContinue;
      pendingAutoContinue = false;
      const win = getWin();
      const root = typeof getRoot === 'function' ? getRoot() : null;
      const view = typeof getView === 'function' ? String(getView() || '') : '';
      const viewChanged = view !== lastView;

      if (state.mode === 'auto') {
        const sig = uiTreeSignature(extractVisibleUiTree(root, win));
        if (forceContinue || viewChanged || sig !== lastTreeSig) {
          advance();
        }
        return;
      }

      if (viewChanged) {
        advance();
        return;
      }

      if (state.step && state.step.target_id) {
        const hit = findGuideTarget(root, state.step.target_id, win);
        if (hit && hit.item && hit.item.bounds) {
          if (!boundsEqual(state.step.target_bounds, hit.item.bounds)) {
            state.step = { ...state.step, target_bounds: hit.item.bounds };
            notify();
          }
        } else {
          advance();
        }
      }
    }, 250);
  }

  function overlayHTML() {
    if (!state.active) return '';
    const win = getWin();
    const bounds = state.step && state.step.target_bounds ? state.step.target_bounds : null;
    const pos = computePositions(bounds, win);

    const spotlight = bounds
      ? `<div class="sm-spotlight" style="left:${bounds[0] - 4}px;top:${bounds[1] - 4}px;width:${Math.max(12, bounds[2] - bounds[0] + 8)}px;height:${Math.max(12, bounds[3] - bounds[1] + 8)}px" aria-hidden="true"></div>`
      : '';

    const statusText = state.done
      ? 'Done'
      : state.busy
        ? 'Scanning…'
        : `Step ${state.stepCount} of ${GUIDE_MAX_STEPS}`;

    const message = state.busy && !state.step
      ? 'Looking at this screen…'
      : (state.step ? state.step.instruction_text : '');

    const hitlVerb = state.pendingHitl && state.pendingHitl.step.action === 'TYPE' ? 'type into' : 'click';
    const hitlHTML = state.pendingHitl
      ? `<div class="sm-guide-hitl" role="alertdialog" aria-label="Confirm action"><p>Allow Smarty to ${hitlVerb} “${esc(state.pendingHitl.label)}”?</p><div class="sm-guide-actions"><button type="button" class="btn primary sm" data-guide-act="confirmHitl">Confirm</button><button type="button" class="btn outline sm" data-guide-act="cancelHitl">Cancel</button></div></div>`
      : '';

    const errHTML = state.error
      ? `<p class="sm-guide-err">${esc(state.error)}</p>`
      : '';

    return [
      '<div class="sm-guide-layer" role="region" aria-label="Smarty UI Guide" aria-live="polite">',
      spotlight,
      `<div class="sm-guide-orb" style="transform:translate3d(${pos.orbX}px,${pos.orbY}px,0)" aria-hidden="true">${smartyAvatarSVG({ state: state.orbState, size: ORB_SIZE })}</div>`,
      `<div class="sm-guide-bubble" style="transform:translate3d(${pos.bubbleX}px,${pos.bubbleY}px,0);width:${pos.bubbleW}px">`,
      '<div class="sm-guide-head">',
      `<span class="sm-guide-step">${esc(statusText)}</span>`,
      '<div class="sm-guide-modes" role="group" aria-label="Guidance mode">',
      `<button type="button" class="sm-guide-mode${state.mode === 'guide' ? ' is-on' : ''}" data-guide-mode="guide" aria-pressed="${state.mode === 'guide' ? 'true' : 'false'}">Guide</button>`,
      `<button type="button" class="sm-guide-mode${state.mode === 'auto' ? ' is-on' : ''}" data-guide-mode="auto" aria-pressed="${state.mode === 'auto' ? 'true' : 'false'}">Auto-Navigate</button>`,
      '</div>',
      '<button type="button" class="sm-guide-stop" data-guide-act="stop" aria-label="Stop guidance">Stop</button>',
      '</div>',
      message ? `<p class="sm-guide-text">${esc(message)}</p>` : '',
      errHTML,
      hitlHTML,
      '</div>',
      '</div>'
    ].join('');
  }

  return {
    state,
    start,
    stop,
    confirmHitl,
    setMode,
    overlayHTML,
    onDomUpdated
  };
}
