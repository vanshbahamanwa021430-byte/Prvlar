import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, statSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readRepoFile, readAllCss, readAllUiJs } from '../helpers/sources.js';

const walk = dir => readdirSync(dir).flatMap(f => {
  if (f === '.git' || f === 'node_modules' || f.startsWith('dist')) return [];
  const p = join(dir, f).replace(/\\/g, '/');
  return statSync(p).isDirectory() ? walk(p) : [p];
});

test('no stray 1-byte m files or hardcoded /workspace/ paths in scripts', () => {
  const all = walk('.');
  assert.deepEqual(all.filter(p => /(^|\/)m$/.test(p)), []);
  const scripts = all.filter(p => p.startsWith('scripts/'));
  for (const s of scripts) assert.doesNotMatch(readFileSync(s, 'utf8'), /['"`]\/workspace\//, s);
});

test('package.json is v0.10.0 and helpers read CSS + UI JS', () => {
  const pkg = JSON.parse(readRepoFile('package.json'));
  assert.equal(pkg.version, '0.10.0');
  assert.equal(pkg.scripts.check, 'node scripts/check-syntax.mjs');
  assert.ok(readAllCss().includes('--bg:'));
  assert.ok(readAllUiJs().includes('window.__atlasBooted'));
  assert.ok(!existsSync('.github/workflows/windows-exe.yml'));
  assert.ok(!existsSync('.github/workflows/ios-app.yml'));
});

test('src and tests are grouped into domain folders with slim top-level entry points', () => {
  const topSrcJs = readdirSync('src').filter(f => f.endsWith('.js'));
  assert.deepEqual(topSrcJs, ['main.js']);
  for (const d of ['core', 'ai', 'study', 'exams', 'code', 'cloud', 'styles']) {
    assert.ok(statSync(join('src', d)).isDirectory(), 'src/' + d);
  }
  const topTests = readdirSync('tests').filter(f => f.endsWith('.test.js'));
  assert.deepEqual(topTests, []);
});
