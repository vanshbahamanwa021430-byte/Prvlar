import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import createDOMPurify from 'dompurify';
import { JSDOM } from 'jsdom';

const r = p => new URL(p, import.meta.url);

test('Milestone 0.2 — production Capacitor & Android network_security_config disable cleartext while dev config is separate', async () => {
  const capProd = JSON.parse(readFileSync(r('../capacitor.config.json'), 'utf8'));
  assert.equal(capProd.appId, 'com.knowledgeatlas.app', 'appId remains frozen');
  assert.equal(capProd.server?.androidScheme, 'https');
  assert.notEqual(capProd.server?.cleartext, true, 'production capacitor.config.json must not set cleartext: true');

  assert.ok(existsSync(r('../capacitor.config.dev.json')), 'separate capacitor.config.dev.json exists for dev live-reload');
  const capDev = JSON.parse(readFileSync(r('../capacitor.config.dev.json'), 'utf8'));
  assert.equal(capDev.server?.cleartext, true);

  const netXml = readFileSync(r('../resources/network_security_config.xml'), 'utf8');
  assert.match(netXml, /cleartextTrafficPermitted="false"/);
  assert.doesNotMatch(netXml, /cleartextTrafficPermitted="true"/);

  const nativeAssets = readFileSync(r('../scripts/native-assets.mjs'), 'utf8');
  assert.match(nativeAssets, /cleartextTrafficPermitted="false"/);
  assert.doesNotMatch(nativeAssets, /<key>NSAllowsArbitraryLoads<\/key>\s*<true\/>/);

  const { verifySecurityConfigs, hasForbiddenSecretOrFile } = await import('../scripts/check-public.mjs');
  assert.deepEqual(verifySecurityConfigs({ capConfig: capProd, netSecXml: netXml }), []);
  assert.ok(verifySecurityConfigs({ capConfig: { server: { cleartext: true } }, netSecXml: netXml }).length > 0, 'fails if cleartext: true');
  assert.ok(verifySecurityConfigs({ capConfig: capProd, netSecXml: '<base-config cleartextTrafficPermitted="true"/>' }).length > 0, 'fails if XML cleartext true');
  assert.ok(hasForbiddenSecretOrFile('release.jks', 'binary'));
  assert.ok(hasForbiddenSecretOrFile('cert.p12', 'binary'));
  assert.ok(hasForbiddenSecretOrFile('bundle.js', 'const k = "sk-' + 'a'.repeat(28) + '";'));
});

test('Milestone 0.2 — AI settings warns clearly when a plain HTTP LAN router URL is entered', async () => {
  const { plainHttpWarning } = await import('../src/ai.js');
  assert.equal(plainHttpWarning('https://api.groq.com/openai/v1'), '');
  const lanWarn = plainHttpWarning('http://192.168.1.20:20128/v1', { isNativeApp: true });
  assert.match(lanWarn, /https:\/\//i);
  assert.match(lanWarn, /cleartext|blocked|Plain HTTP/i);
  const localMobileWarn = plainHttpWarning('http://localhost:20128/v1', { isNativeApp: true });
  assert.match(localMobileWarn, /https:\/\/|this device|Windows/i);
});

test('Milestone 0.2 — Electron main-window CSP drops unsafe-eval, locks webPreferences, and restricts navigation/fetches to https', () => {
  const mainSrc = readFileSync(r('../electron/main.cjs'), 'utf8');
  assert.match(mainSrc, /contextIsolation:\s*true/);
  assert.match(mainSrc, /nodeIntegration:\s*false/);
  assert.match(mainSrc, /sandbox:\s*true/);
  assert.match(mainSrc, /webSecurity:\s*true/);

  const guard = createRequire(import.meta.url)('../electron/net-guard.cjs');
  assert.equal(typeof guard.MAIN_CSP, 'string');
  assert.ok(!guard.MAIN_CSP.split(';').find(d => d.trim().startsWith('script-src')).includes("'unsafe-eval'"), 'MAIN_CSP script-src must not include broad unsafe-eval');
  assert.match(guard.MAIN_CSP, /'wasm-unsafe-eval'/);
  assert.match(guard.MAIN_CSP, /object-src 'none'/);

  assert.equal(guard.externalUrlAllowed('https://wa.me/919999999999'), true);
  assert.equal(guard.externalUrlAllowed('https://github.com/HKUDS/DeepTutor'), true);
  assert.equal(guard.externalUrlAllowed('mailto:vanshbahamanwa021430@gmail.com'), true);
  for (const bad of ['http://example.com', 'javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,<script>alert(1)</script>', 'vbscript:msgbox(1)']) {
    assert.equal(guard.externalUrlAllowed(bad), false, `must reject external URL: ${bad}`);
  }
  assert.equal(guard.publicUrlAllowed(new URL('http://example.com/paper.pdf')), false, 'net:get blocks plain http');
  assert.equal(guard.publicUrlAllowed(new URL('https://example.com/paper.pdf')), true);
});

test('Milestone 0.2 — DOMPurify (^3.4.17) sanitizes AI Markdown, inline SVG, Mermaid SVG, KaTeX HTML, DOCX/PDF/TXT previews, and external URLs', async () => {
  const { window } = new JSDOM('<!doctype html><html><body></body></html>');
  const purify = createDOMPurify(window);
  assert.equal(purify.isSupported, true, 'JSDOM provides full DOMImplementation for DOMPurify');

  const {
    setDOMPurifyInstance,
    sanitizerReady,
    sanitizeRichHtml,
    sanitizeSvgMarkup,
    sanitizeMermaidSvg,
    sanitizeMathHtml,
    sanitizePreviewHtml,
    sanitizeDocxHtml,
    safeExternalUrl
  } = await import('../src/sanitize.js');

  // Fail-closed check: unsupported DOMPurify shim must be rejected and fall back safely
  setDOMPurifyInstance(null);
  setDOMPurifyInstance({ sanitize: x => x, isSupported: false });
  assert.equal(sanitizerReady(), false, 'unsupported DOMPurify instance must not be accepted');
  const preLoadClean = sanitizeRichHtml('<p>Safe</p><img src=x onerror="alert(1)"><script>evil()</script><div onmouseover="steal()">x</div>');
  assert.doesNotMatch(preLoadClean, /onerror|onmouseover|<script|<img/i);
  assert.equal(sanitizeSvgMarkup('<svg onload="alert(1)"></svg>'), '');

  setDOMPurifyInstance(purify);
  assert.equal(sanitizerReady(), true);

  // 1. AI Markdown / answer HTML
  const dirtyAi = '<p>Force = <strong>ma</strong></p><button class="cite" data-node="s1">1.2</button><img src=x onerror="alert(1)"><script>evil()</script><a href="javascript:alert(2)">bad</a><div onmouseover="steal()">hover</div>';
  const cleanAi = sanitizeRichHtml(dirtyAi);
  assert.match(cleanAi, /<strong>ma<\/strong>/);
  assert.match(cleanAi, /data-node="s1"/);
  assert.doesNotMatch(cleanAi, /onerror|onmouseover|<script|javascript:/i);

  // 2. Inline SVG
  const dirtySvg = '<svg viewBox="0 0 10 10" onload="alert(1)"><script>alert(1)</script><foreignObject><img src=x onerror=alert(1)></foreignObject><a xlink:href="javascript:alert(1)"><circle cx="5" cy="5" r="4"/></a></svg>';
  const cleanSvg = sanitizeSvgMarkup(dirtySvg);
  assert.match(cleanSvg, /<circle/);
  assert.doesNotMatch(cleanSvg, /onload|<script|<foreignObject|javascript:|xlink:href/i);

  // 3. Mermaid SVG (keeps foreignObject label text, strips XSS inside foreignObject — both standalone and cached inside AI rich HTML)
  const dirtyMermaid = '<svg viewBox="0 0 100 50"><g><foreignObject width="80" height="30"><div>Equilibrium<img src=x onerror="alert(1)"><script>x()</script><a href="javascript:evil()">link</a></div></foreignObject></g></svg>';
  const cleanMermaid = sanitizeMermaidSvg(dirtyMermaid);
  assert.match(cleanMermaid, /Equilibrium/);
  assert.doesNotMatch(cleanMermaid, /onerror|<script|javascript:/i);
  const cleanCachedInAi = sanitizeRichHtml(`<figure class="ai-diagram is-drawn">${cleanMermaid}</figure>`);
  assert.match(cleanCachedInAi, /Equilibrium/);
  assert.doesNotMatch(cleanCachedInAi, /onerror|<script|javascript:/i);

  // 4. KaTeX HTML
  const dirtyMath = '<span class="katex"><span class="katex-mathml"><math><mi>E</mi></math></span><img src=x onerror=alert(1)><script>alert(1)</script></span>';
  const cleanMath = sanitizeMathHtml(dirtyMath);
  assert.match(cleanMath, /class="katex"/);
  assert.doesNotMatch(cleanMath, /onerror|<script|<img/i);

  // 5. PDF/TXT/DOCX preview HTML
  const cleanPreview = sanitizePreviewHtml('<p>Line 1<br>Line 2</p><img src=x onerror=alert(1)><iframe src="https://evil.example"></iframe>');
  assert.match(cleanPreview, /<p>Line 1<br>Line 2<\/p>/);
  assert.doesNotMatch(cleanPreview, /onerror|<iframe|<img/i);

  const cleanDocx = sanitizeDocxHtml('<h1>Chapter 1</h1><p>Body<img src=x onerror=alert(1)></p><script>bad()</script>');
  assert.match(cleanDocx, /<h1>Chapter 1<\/h1>/);
  assert.doesNotMatch(cleanDocx, /onerror|<script/i);

  // 6. URL scheme allowlist
  assert.equal(safeExternalUrl('https://arxiv.org/abs/2604.26962'), 'https://arxiv.org/abs/2604.26962');
  assert.equal(safeExternalUrl('mailto:vanshbahamanwa021430@gmail.com'), 'mailto:vanshbahamanwa021430@gmail.com');
  assert.equal(safeExternalUrl('javascript:alert(1)'), '');
  assert.equal(safeExternalUrl('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(safeExternalUrl('http://insecure.example.com'), '');
});

test('Milestone 0.2 — SECURITY_HARDENING.md documents non-secret proxy token & Milestone 2.5 replacement, and .gitignore blocks keystores', () => {
  assert.ok(existsSync(r('../docs/SECURITY_HARDENING.md')), 'docs/SECURITY_HARDENING.md exists');
  const doc = readFileSync(r('../docs/SECURITY_HARDENING.md'), 'utf8');
  assert.match(doc, /freeToken/);
  assert.match(doc, /VITE_PRVLAR_PROXY_TOKEN/);
  assert.match(doc, /Milestone 2\.5/);
  const gi = readFileSync(r('../.gitignore'), 'utf8');
  assert.match(gi, /\*\.jks/);
  assert.match(gi, /\*\.p12/);
});
