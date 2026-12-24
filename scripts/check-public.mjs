// Fails if the public web build contains anything university-specific, personal-only, leaked keys/keystores, or production cleartext.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

// Banned words are stored as [length, sha256 prefix] so this public file doesn't itself contain the names it guards
// against (0.9.8: developer credits are allowed in public by the owner; usernames/greetings still are not) (university, self-hosted router, theme assets, people). Any text substring that hashes to one fails the build.
const BANNED = [[8, '7f63b04d570bba85'], [10, '8bec29be9ea39502'], [9, '75348dc2f26cf086'], [7, '59d98c516f8b4e28'], [10, '2aeea9519198f6ea']];
const LENS = [...new Set(BANNED.map(b => b[0]))], SET = new Set(BANNED.map(b => b.join(':')));
const h = t => createHash('sha256').update(t).digest('hex').slice(0, 16);
const SECRET_PATTERNS = [
  /[a-z0-9._%+-]+@gmail\.com/i,
  /AIza[0-9A-Za-z_-]{30,}/,
  /gsk_[0-9A-Za-z]{30,}/,
  /\bsk-(?:proj-)?[0-9A-Za-z_-]{20,}\b/,
  /GOCSPX-[0-9A-Za-z_-]{15,}/,
  /\b1\/\/[0-9A-Za-z_-]{20,}\b/
];
const KEYSTORE_FILE = /\.(jks|keystore|p12|pfx)$/i;
// The one address the owner chose to publish as the privacy/grievance contact (31 Oct 2026). Any other email still fails.
const PUBLIC_CONTACT = 'vanshbahamanwa021430@gmail.com';

const bannedIn = text => {
  const seen = new Set();
  for (const tok of text.toLowerCase().match(/[a-z0-9]{4,64}/g) || []) {
    if (seen.has(tok)) continue;
    seen.add(tok);
    for (const n of LENS) {
      for (let i = 0; i + n <= tok.length; i++) {
        const sub = tok.slice(i, i + n);
        if (SET.has(n + ':' + h(sub))) return sub;
      }
    }
  }
  return null;
};

export function verifySecurityConfigs({ capConfig, netSecXml } = {}) {
  const errs = [];
  if (!capConfig || capConfig.appId && capConfig.appId !== 'com.knowledgeatlas.app') {
    errs.push('capacitor.config.json: appId must remain com.knowledgeatlas.app');
  }
  if (capConfig?.server?.cleartext === true) {
    errs.push('capacitor.config.json: production config must not set server.cleartext: true (use capacitor.config.dev.json for dev)');
  }
  if (typeof netSecXml === 'string') {
    if (/cleartextTrafficPermitted="true"/.test(netSecXml) || !/cleartextTrafficPermitted="false"/.test(netSecXml)) {
      errs.push('resources/network_security_config.xml: must set cleartextTrafficPermitted="false"');
    }
  }
  return errs;
}

export function hasForbiddenSecretOrFile(filePath, textContent = '') {
  if (KEYSTORE_FILE.test(filePath)) return `${filePath}: signing keystore/certificate file prohibited in build`;
  const clean = String(textContent).split(PUBLIC_CONTACT).join('[public-contact]');
  const patterns = /third-party-licenses\.txt$/.test(filePath) ? SECRET_PATTERNS.slice(1) : SECRET_PATTERNS;
  for (const r of patterns) {
    const m = clean.match(r);
    if (m) return `${filePath}: ${r}`;
  }
  return null;
}

export function scanPublicBuild(dir = 'dist', repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))) {
  const hits = [];
  const capPath = join(repoRoot, 'capacitor.config.json');
  const xmlPath = join(repoRoot, 'resources/network_security_config.xml');
  if (existsSync(capPath)) {
    const capConfig = JSON.parse(readFileSync(capPath, 'utf8'));
    const netSecXml = existsSync(xmlPath) ? readFileSync(xmlPath, 'utf8') : undefined;
    hits.push(...verifySecurityConfigs({ capConfig, netSecXml }));
  }
  const SKIP = /^(node_modules|build|\.gradle|Pods)$/;   // generated folders (rebuilt from the clean source)
  const walk = d => readdirSync(d).forEach(f => {
    const p = join(d, f);
    if (statSync(p).isDirectory()) return SKIP.test(f) ? null : walk(p);
    if (KEYSTORE_FILE.test(f)) { hits.push(`${p}: signing keystore/certificate prohibited in build`); return; }
    if (/\.(js|mjs|cjs|css|html|json|webmanifest|txt|svg|md|xml)$/.test(f)) {
      const raw = readFileSync(p, 'utf8');
      const t = raw.split(PUBLIC_CONTACT).join('[public-contact]');
      for (const r of (/third-party-licenses\.txt$/.test(p) ? SECRET_PATTERNS.slice(1) : SECRET_PATTERNS)) {
        const m = t.match(r);
        if (m) hits.push(`${p}: ${r} → …${t.slice(Math.max(0, m.index - 40), m.index + 40)}…`);
      }
      const w = bannedIn(t);
      if (w) hits.push(`${p}: banned word (length ${w.length})`);
    }
  });
  walk(dir);
  const files = [];
  const list = d => readdirSync(d).forEach(f => {
    const p = join(d, f);
    statSync(p).isDirectory() ? (SKIP.test(f) ? null : list(p)) : files.push(p);
  });
  list(dir);
  for (const f of files) if (/catalog/i.test(f) || KEYSTORE_FILE.test(f) || bannedIn(f)) hits.push('file: ' + f);
  return { hits, fileCount: files.length };
}

const isCli = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isCli) {
  const dir = process.argv[2] || 'dist';
  const { hits, fileCount } = scanPublicBuild(dir);
  if (hits.length) {
    console.error('PUBLIC BUILD CHECK FAILED\n' + hits.join('\n'));
    process.exit(1);
  }
  console.log(`Public build clean: ${fileCount} files scanned, cleartext disabled, no banned owner words, personal names, emails, phone numbers, keystores or API keys, no catalog.`);
}
