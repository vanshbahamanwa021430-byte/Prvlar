import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = new URL('../../', import.meta.url);
const ROOT_DIR = fileURLToPath(REPO_ROOT);

export function readRepoFile(relPath) {
  const clean = String(relPath).replace(/\\/g, '/').replace(/^(?:\.\/|\/)+/, '');
  return readFileSync(join(ROOT_DIR, clean), 'utf8');
}

function expandCss(filePath, seen = new Set()) {
  const abs = resolve(filePath);
  if (seen.has(abs)) return '';
  seen.add(abs);
  const dir = dirname(abs);
  const raw = readFileSync(abs, 'utf8');
  const expanded = raw.replace(
    /@import\s+(?:url\(\s*)?(['"]?)(\.\.?\/[^'")\s;]+)\1\s*\)?\s*;/g,
    (_, _q, rel) => expandCss(resolve(dir, rel), seen)
  );
  return expanded.replace(/url\((['"]?)(?:\.\.\/)+assets\//g, 'url($1./assets/');
}

export function readAllCss() {
  return expandCss(join(ROOT_DIR, 'src/style.css'));
}

function walkJs(dir, relPrefix) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return [];
  return readdirSync(dir).flatMap(name => {
    const abs = join(dir, name);
    const rel = `${relPrefix}/${name}`;
    if (statSync(abs).isDirectory()) return walkJs(abs, rel);
    return name.endsWith('.js') ? [rel] : [];
  });
}

export function readAllUiJs() {
  const uiFiles = walkJs(join(ROOT_DIR, 'src/ui'), 'src/ui').sort();
  return ['src/main.js', ...uiFiles].map(readRepoFile).join('\n');
}
