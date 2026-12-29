// Cross-platform recursive test runner (Windows shells don't expand globs). 0.9.9+: lint gate first (errors fail).
import { readdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const walk = dir => readdirSync(dir).flatMap(f => {
  const p = `${dir}/${f}`;
  return statSync(p).isDirectory() ? walk(p) : p.endsWith('.test.js') ? [p] : [];
});
const files = walk('tests').sort();

if (!process.env.SKIP_LINT) {
  const eslint = new URL('../node_modules/eslint/bin/eslint.js', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
  const lint = spawnSync(process.execPath, [eslint, '--quiet', 'src', 'electron', 'scripts', 'proxy', 'tests'], { stdio: 'inherit' });
  if (lint.status !== 0) { console.error('Lint failed (fix the errors above).'); process.exit(lint.status ?? 1); }
  console.log('Lint: 0 errors');
}
process.exit(spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' }).status ?? 1);
