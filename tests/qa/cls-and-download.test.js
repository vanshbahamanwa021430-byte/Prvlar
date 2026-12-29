import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readRepoFile, readAllCss } from '../helpers/sources.js';
import { heroArt } from '../../src/core/brand.js';

const indexHtml = readRepoFile('index.html');
const css = readAllCss();
const viteConfig = readRepoFile('vite.config.js');
const moreJs = readRepoFile('src/ui/views/more.js');
const mainJs = readRepoFile('src/main.js');

test('index.html preloads boot script font and reserves intro splash dimensions', () => {
  assert.match(indexHtml, /<link\s+rel="preload"\s+href="\.\/fonts\/PinyonScript-latin\.ttf"\s+as="font"\s+type="font\/ttf"\s+crossorigin>/);
  assert.match(indexHtml, /<svg[^>]*class="intro-p"[^>]*width="148"[^>]*height="148"/);
  assert.match(indexHtml, /#intro\s*\{[^}]*contain:\s*layout style/);
  assert.match(indexHtml, /#intro\s+\.intro-word\s*\{[^}]*height:\s*48px/);
});

test('heroArt() declares explicit intrinsic dimensions', () => {
  const svg = heroArt();
  assert.match(svg, /<svg[^>]*class="hero-art"[^>]*width="360"[^>]*height="250"/);
});

test('CSS reserves stable space for scrollbars, fonts, header bars, and hero art without :is()', () => {
  assert.match(css, /scrollbar-gutter:\s*stable/);
  assert.match(css, /font-size-adjust:\s*from-font/);
  assert.match(css, /\.hero-art-wrap\s*\{[^}]*min-height:\s*200px/);
  assert.match(css, /\.topbar\s*\{[^}]*min-height:\s*74px/);
  assert.match(css, /\.mbar\s*\{[^}]*min-height:\s*57px/);
  assert.match(css, /\.wordmark\s*\{[^}]*min-height:\s*32px/);
  assert.equal(css.includes(':is('), false);
});

test('main.js defers initial render until boot fonts settle and stays under 220 lines', () => {
  assert.match(mainJs, /refresh\(\{\s*deferRender:\s*true\s*\}\)/);
  assert.match(mainJs, /preloadBootFonts\(\)/);
  assert.ok(mainJs.split('\n').length < 220, `main.js is ${mainJs.split('\n').length} lines`);
});

test('vite.config.js /download/ works on Vercel and pre-releases with reserved layout space', () => {
  assert.match(viteConfig, /data-repo="\$\{REPO\}"/);
  assert.match(viteConfig, /const REPO = 'vanshbahamanwa021430-byte\/Prvlar'/);
  assert.match(viteConfig, /<img src="\.\.\/icons\/icon-192\.png" width="40" height="40"/);
  assert.match(viteConfig, /\.primary\{[^}]*min-height:122px/);
  assert.match(viteConfig, /\/releases\/tags\/v'\+ver/);
  assert.match(viteConfig, /\/releases\/latest/);
});

test('more.js links web users directly to ./download/', () => {
  assert.match(moreJs, /href="\.\/download\/"/);
  assert.match(moreJs, /!isNative\(\)/);
});
