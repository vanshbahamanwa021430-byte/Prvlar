import test from 'node:test';
import assert from 'node:assert/strict';
import { overlap, keyboardState, setupKeyboard } from '../../src/core/keyboard.js';
import { readAllCss, readRepoFile } from '../helpers/sources.js';

function createEmitter() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    emit(type, event = {}) {
      for (const fn of listeners.get(type) || []) fn(event);
    },
    has(type) {
      return (listeners.get(type) || []).length > 0;
    },
  };
}

function createEnv({ innerHeight = 800, innerWidth = 390, vvHeight = 800, activeElement = null } = {}) {
  const props = new Map();
  const classes = new Set();
  const root = {
    style: { setProperty: (k, v) => props.set(k, v) },
    classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) },
  };
  const vv = Object.assign(createEmitter(), { height: vvHeight, offsetTop: 0 });
  const win = Object.assign(createEmitter(), {
    innerHeight,
    innerWidth,
    visualViewport: vv,
    matchMedia: q => ({ matches: q.includes('759') ? win.innerWidth < 760 : false }),
  });
  const doc = Object.assign(createEmitter(), {
    documentElement: root,
    activeElement,
  });
  return { win, doc, vv, props, classes };
}

test('keyboardState marks open=true when adjustResize shrinks innerHeight even though --kb overlap is 0', () => {
  const s = keyboardState({ innerHeight: 480, vvHeight: 480, nativeKb: 320, baseHeight: 800, inputFocused: true, narrow: true });
  assert.equal(s.kb, 0, 'no double bottom offset when WebView already resized');
  assert.equal(s.open, true, 'kb-open must still activate so Smarty FAB lifts out of the typing zone');
});

test('keyboardState marks open=true when mobile input is focused or visualViewport shrinks', () => {
  assert.equal(keyboardState({ innerHeight: 800, vvHeight: 500, baseHeight: 800 }).open, true);
  assert.equal(keyboardState({ innerHeight: 800, vvHeight: 800, baseHeight: 800, inputFocused: true, narrow: true }).open, true);
  assert.equal(keyboardState({ innerHeight: 900, vvHeight: 900, baseHeight: 900, inputFocused: false, narrow: false }).open, false);
  assert.equal(overlap({ innerHeight: 800, vvHeight: 480 }), 320);
});

test('setupKeyboard listens to resize, focusin, focusout (80ms settle), visualViewport and handles editable focus', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const env = createEnv({ innerHeight: 800, innerWidth: 390, vvHeight: 800 });
  let scrolled = 0;
  const textarea = { tagName: 'TEXTAREA', scrollIntoView: () => { scrolled++; } };
  const checkbox = { tagName: 'INPUT', type: 'checkbox', scrollIntoView: () => { scrolled++; } };
  const contentEd = { tagName: 'DIV', getAttribute: k => (k === 'contenteditable' ? 'true' : null), scrollIntoView: () => { scrolled++; } };

  const apply = setupKeyboard({ win: env.win, doc: env.doc });
  assert.equal(typeof apply, 'function');
  assert.equal(env.win.has('resize'), true);
  assert.equal(env.vv.has('resize'), true);
  assert.equal(env.doc.has('focusin'), true);
  assert.equal(env.doc.has('focusout'), true);
  assert.equal(env.classes.has('kb-open'), false);
  assert.equal(env.props.get('--kb'), '0px');

  // Textarea focus on narrow viewport opens kb-open and triggers reveal()
  env.doc.activeElement = textarea;
  env.doc.emit('focusin', { target: textarea });
  assert.equal(env.classes.has('kb-open'), true);
  assert.equal(env.props.get('--kb'), '0px');
  t.mock.timers.tick(60);
  assert.equal(scrolled, 1, 'reveal() runs on transition to open=true');

  // focusout waits 80ms before clearing kb-open
  env.doc.activeElement = null;
  env.doc.emit('focusout', { target: textarea });
  t.mock.timers.tick(50);
  assert.equal(env.classes.has('kb-open'), true, 'kb-open stays active during 80ms focusout settle');
  t.mock.timers.tick(40);
  assert.equal(env.classes.has('kb-open'), false, 'kb-open clears after 80ms settle');

  // Non-text input (checkbox) does not trigger kb-open
  env.doc.activeElement = checkbox;
  env.doc.emit('focusin', { target: checkbox });
  assert.equal(env.classes.has('kb-open'), false);

  // contenteditable="true" triggers kb-open on narrow viewport
  env.doc.activeElement = contentEd;
  env.doc.emit('focusin', { target: contentEd });
  assert.equal(env.classes.has('kb-open'), true);

  // adjustResize window shrink keeps kb-open true with --kb 0px
  env.doc.activeElement = null;
  env.win.innerHeight = 480;
  env.vv.height = 480;
  env.win.emit('resize');
  assert.equal(env.classes.has('kb-open'), true);
  assert.equal(env.props.get('--kb'), '0px');

  // visualViewport shrink sets --kb and kb-open
  env.win.innerHeight = 800;
  env.vv.height = 500;
  env.vv.emit('resize');
  assert.equal(env.classes.has('kb-open'), true);
  assert.equal(env.props.get('--kb'), '300px');
});

test('CSS lifts .sm-fab upward out of the writing area when .kb-open is active and offsets by --kb otherwise', () => {
  const css = readAllCss();
  assert.match(css, /\.sm-fab\s*\{[^}]*bottom:\s*calc\(18px \+ env\(safe-area-inset-bottom,\s*0px\) \+ var\(--kb\)\)/);
  assert.match(css, /\.kb-open \.sm-fab\s*\{[^}]*top:\s*calc\(56px \+ env\(safe-area-inset-top,\s*0px\)\)[^}]*bottom:\s*auto/);
  assert.doesNotMatch(css, /\.kb-open \.tabbar,\s*\.kb-open \.sm-fab,\s*\.kb-open \.focus-pill\s*\{\s*display:\s*none;/);
  assert.match(css, /\.sm-fab\s*\{[^}]*transition:\s*top \.18s ease,\s*bottom \.18s ease,\s*transform \.18s ease,\s*width \.18s ease,\s*height \.18s ease/);
  assert.match(css, /\.smarty \.composer\s*\{[^}]*bottom:\s*calc\(12px \+ env\(safe-area-inset-bottom,\s*0px\) \+ var\(--kb\)\)/);
  assert.match(css, /\.main\s*\{[^}]*var\(--kb\)/);
  assert.doesNotMatch(css, /:is\(/);
});

test('smFabHTML hides .sm-fab when state.smEv sheet is open', () => {
  const main = readRepoFile('src/ui/shell.js');
  const fnStart = main.indexOf('export function smFabHTML()');
  assert.ok(fnStart >= 0);
  const body = main.slice(fnStart, fnStart + 450);
  assert.match(body, /const fab = .*hide \|\| e.*\? '' :/);
});
