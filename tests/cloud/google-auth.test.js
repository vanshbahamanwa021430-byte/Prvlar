import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { isAllowedWebHost, preloadGis, validateUserInfo } from '../../src/cloud/cloud.js';
import { readAllCss, readAllUiJs, readRepoFile } from '../helpers/sources.js';

const { googleSignIn } = createRequire(import.meta.url)('../../electron/net-guard.cjs');

test('web host check accepts 127.0.0.1 as well as localhost, [::1], desktop, and https', () => {
  assert.equal(isAllowedWebHost('http:', '127.0.0.1', false), true);
  assert.equal(isAllowedWebHost('http:', 'localhost', false), true);
  assert.equal(isAllowedWebHost('http:', '[::1]', false), true);
  assert.equal(isAllowedWebHost('app:', 'atlas', true), true);
  assert.equal(isAllowedWebHost('https:', 'vanshbahamanwa021430-byte.github.io', false), true);
  assert.equal(isAllowedWebHost('http:', 'example.com', false), false);
});

test('preloadGis is a safe no-op in non-DOM/Node environments', () => {
  assert.equal(typeof preloadGis, 'function');
  assert.doesNotThrow(() => preloadGis());
});

test('validateUserInfo rejects missing email or non-200 response instead of saving blank account', () => {
  assert.throws(() => validateUserInfo(401, {}), /verify your Google account/i);
  assert.throws(() => validateUserInfo(200, { name: 'No Email' }), /email address/i);
  assert.deepEqual(validateUserInfo(200, { email: 'a@b.com', name: 'A', picture: 'p' }), { email: 'a@b.com', name: 'A', picture: 'p' });
});

test('sheets and toasts stack above .onboard (z-index 300) so 18+ prompt is never hidden behind Welcome gate', () => {
  const css = readAllCss();
  const zOf = sel => Number((css.match(new RegExp(sel + '\\s*\\{[^}]*z-index:\\s*(\\d+)')) || [])[1]);
  assert.ok(zOf('\\.sheet-backdrop') > 300 && zOf('\\.sheet') > zOf('\\.sheet-backdrop'));
  assert.ok(zOf('\\.toasts') > zOf('\\.sheet'));
});

test('desktop implicit fallback surfaces ?error= query string from OAuth redirect', async () => {
  const r = await googleSignIn({ clientId: 'web-cid', port: 0 }, {
    openExternal: u => {
      const auth = new URL(u), back = new URL(auth.searchParams.get('redirect_uri'));
      back.searchParams.set('error', 'access_denied');
      back.searchParams.set('state', auth.searchParams.get('state'));
      fetch(back).catch(() => {});
    },
    fetch: async () => ({ json: async () => ({}) })
  });
  assert.equal(r.error, 'access_denied');
});

test('desktop implicit fallback rejects ?error= redirect when state is missing or mismatched', async () => {
  const missing = await googleSignIn({ clientId: 'web-cid', port: 0 }, {
    openExternal: u => {
      const auth = new URL(u), back = new URL(auth.searchParams.get('redirect_uri'));
      back.searchParams.set('error', 'access_denied');
      fetch(back).catch(() => {});
    },
    fetch: async () => ({ json: async () => ({}) })
  });
  assert.equal(missing.error, 'State mismatch');

  const mismatched = await googleSignIn({ clientId: 'web-cid', port: 0 }, {
    openExternal: u => {
      const auth = new URL(u), back = new URL(auth.searchParams.get('redirect_uri'));
      back.searchParams.set('error', 'access_denied');
      back.searchParams.set('state', 'wrong-state');
      fetch(back).catch(() => {});
    },
    fetch: async () => ({ json: async () => ({}) })
  });
  assert.equal(mismatched.error, 'State mismatch');
});

test('Electron CSP connect-src includes oauth2.googleapis.com, accounts.google.com, and GitHub Pages host', () => {
  const em = readRepoFile('electron/main.cjs');
  assert.match(em, /connect-src[^"]*https:\/\/oauth2\.googleapis\.com/);
  assert.match(em, /connect-src[^"]*https:\/\/accounts\.google\.com/);
  assert.match(em, /connect-src[^"]*https:\/\/vanshbahamanwa021430-byte\.github\.io/);
});

test('requireAdult supports immediate continuation on ageConfirm and preloads GIS on Welcome/Account screens', () => {
  const ui = readAllUiJs();
  assert.match(ui, /function requireAdult\(what,\s*onConfirm\s*=\s*null\)/);
  assert.match(ui, /state\.ageAsk\s*=\s*\{\s*what,\s*onConfirm\s*\}/);
  assert.match(ui, /ageConfirm\(\)\s*\{[\s\S]*?typeof fn === 'function'[\s\S]*?run\(fn\)/);
  assert.match(ui, /welcomeHTML\(\)\s*\{[\s\S]*?preloadGis\(\)/);
  assert.match(ui, /accountHTML\(\)\s*\{[\s\S]*?preloadGis\(\)/);
});

test('GoogleDrivePlugin rejects stale pending calls and maps ApiException statusCode 10', () => {
  const java = readRepoFile('resources/android/java/GoogleDrivePlugin.java');
  assert.match(java, /if\s*\(pending\s*!=\s*null\)/);
  assert.match(java, /ApiException/);
  assert.match(java, /getStatusCode\(\)/);
  assert.match(java, /==\s*10\b/);
});
