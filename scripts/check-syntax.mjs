import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const TARGETS = ['src', 'electron', 'scripts', 'tests', 'public/compat.js'];
const JS_RE = /\.(?:js|mjs|cjs)$/;

function walk(p) {
  if (!existsSync(p)) return [];
  const st = statSync(p);
  if (!st.isDirectory()) return JS_RE.test(p) ? [p] : [];
  return readdirSync(p).flatMap(name => walk(join(p, name)));
}

const files = TARGETS.flatMap(walk).sort();

function checkFile(file) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, ['--check', file], { stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    child.stderr.on('data', chunk => { err += chunk; });
    child.on('close', code => resolve({ file, ok: code === 0, err }));
  });
}

const CONCURRENCY = 8;
let idx = 0;
const failures = [];

async function worker() {
  while (idx < files.length) {
    const file = files[idx++];
    const res = await checkFile(file);
    if (!res.ok) failures.push(res);
  }
}

await Promise.all(Array.from({ length: Math.min(CONCURRENCY, files.length || 1) }, () => worker()));

if (failures.length) {
  for (const f of failures) process.stderr.write(f.err || `Syntax check failed: ${f.file}\n`);
  process.exit(1);
}
console.log(`Syntax OK: ${files.length} files checked.`);
