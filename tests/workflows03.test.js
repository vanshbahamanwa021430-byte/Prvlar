import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const WF_DIR = join(ROOT, '.github', 'workflows');

const PINNED = {
  'actions/checkout': '3d3c42e5aac5ba805825da76410c181273ba90b1',
  'actions/setup-node': '8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce',
  'actions/setup-java': 'd1374f8ac74474200d16ef8ecee22c7ae7a51880',
  'actions/cache': '27d5ce7f107fe9357f9df03efb73ab90386fccae',
  'actions/upload-artifact': '043fb46d1a93c77aae656e7c1c64a875d1fc6a0a',
  'actions/download-artifact': '3e5f45b2cfb9172054b4087a40e8e0b5a5461e7c',
  'actions/github-script': 'ed597411d8f924073f98dfc5c65a23a2325f34cd',
  'actions/upload-pages-artifact': '184611a949513b20f61dfa428290541c8711cfdf',
  'actions/deploy-pages': '368f82528645a54fb793d4d04e342629a3f51346',
  'softprops/action-gh-release': '76df9a0d4636bcedaa4271df5a97749b18adabf5'
};

function loadWorkflows() {
  return readdirSync(WF_DIR)
    .filter(f => f.endsWith('.yml') || f.endsWith('.yaml'))
    .sort()
    .map(name => {
      const fullPath = join(WF_DIR, name);
      const raw = readFileSync(fullPath, 'utf8');
      const doc = yaml.load(raw);
      return { name, raw, doc };
    });
}

test('Milestone 0.3 — all .github YAML files parse cleanly and contain zero legacy Node 20/22 or unsecure overrides', () => {
  const bugRaw = readFileSync(join(ROOT, '.github', 'ISSUE_TEMPLATE', 'bug.yml'), 'utf8');
  const bugDoc = yaml.load(bugRaw);
  assert.equal(typeof bugDoc.name, 'string');

  const workflows = loadWorkflows();
  assert.ok(workflows.length >= 9, 'expected all repository workflows to be audited');

  for (const { name, raw, doc } of workflows) {
    assert.ok(doc && typeof doc === 'object', `${name} must parse to an object`);
    assert.doesNotMatch(raw, /ACTIONS_ALLOW_USE_UNSECURE_NODE_VERSION/, `${name}: must never enable unsecure Node override`);
    assert.doesNotMatch(raw, /always-auth/, `${name}: must never set always-auth`);
    assert.doesNotMatch(raw, /allow-unsafe-pr-checkout\s*:\s*true/i, `${name}: must never set allow-unsafe-pr-checkout: true`);
    assert.doesNotMatch(raw, /@(v[1-5])\b/, `${name}: must have zero legacy @v1-@v5 action tags`);
    assert.doesNotMatch(raw, /action-gh-release@v[12]\b/, `${name}: must have zero EOL action-gh-release@v1/@v2`);

    for (const [jobId, job] of Object.entries(doc.jobs || {})) {
      for (const step of job.steps || []) {
        if (!step.uses) continue;
        const [actionRepo, ref] = String(step.uses).split('@');
        assert.match(ref || '', /^[0-9a-f]{40}$/, `${name} (${jobId}): ${step.uses} must be pinned to a 40-char commit SHA`);
        if (PINNED[actionRepo]) {
          assert.equal(ref, PINNED[actionRepo], `${name} (${jobId}): ${actionRepo} must use verified SHA ${PINNED[actionRepo]}`);
        }
        if (actionRepo === 'actions/checkout') {
          assert.equal(step.with?.['persist-credentials'], false, `${name} (${jobId}): actions/checkout must set persist-credentials: false`);
        }
        if (actionRepo === 'actions/setup-node') {
          assert.equal(String(step.with?.['node-version']), '24', `${name} (${jobId}): actions/setup-node must target Node 24`);
          if (job.permissions?.contents === 'write') {
            assert.equal(step.with?.['package-manager-cache'], false, `${name} (${jobId}): elevated job must disable package-manager-cache`);
          }
        }
        if (actionRepo === 'actions/setup-java') {
          assert.equal(String(step.with?.['java-version']), '21', `${name} (${jobId}): actions/setup-java must target Java 21`);
        }
      }
    }
  }

  const netlify = readFileSync(join(ROOT, 'netlify.toml'), 'utf8');
  assert.match(netlify, /NODE_VERSION\s*=\s*"24"/, 'netlify.toml must target Node 24');
});

test('Milestone 0.3 — least-privilege permissions and single-publisher release architecture with canonical APK signing', () => {
  const workflows = loadWorkflows();

  for (const { name, doc } of workflows) {
    assert.equal(doc.permissions?.contents, 'read', `${name}: top-level default permissions must set contents: read`);
  }

  const releaseWf = workflows.find(w => w.name === 'release.yml');
  assert.ok(releaseWf, 'release.yml must exist');
  const jobs = releaseWf.doc.jobs || {};
  assert.ok(jobs['build-android'], 'release.yml must define build-android job');
  assert.ok(jobs['build-windows'], 'release.yml must define build-windows job');
  assert.ok(jobs['publish-release'], 'release.yml must define single publish-release job');

  // Build jobs must not hold contents: write or run release publisher directly
  for (const buildJobId of ['build-android', 'build-windows']) {
    const j = jobs[buildJobId];
    assert.notEqual(j.permissions?.contents, 'write', `release.yml (${buildJobId}) must not hold contents: write`);
    for (const s of j.steps || []) {
      assert.ok(!String(s.uses || '').startsWith('softprops/action-gh-release'), `${buildJobId} must not publish releases directly`);
      assert.doesNotMatch(String(s.run || ''), /\bgh\s+release\s+(upload|create)\b/, `${buildJobId} must not run gh release upload/create`);
    }
  }

  // Android signing continuity: v1+v2+v3 + 16 KB zipalign + canonical release key prefix 0E:AD:62:9A
  const androidRuns = (jobs['build-android'].steps || []).map(s => s.run || '').join('\n');
  assert.match(androidRuns, /zipalign"\s+-f\s+-P\s+16\s+4/);
  assert.match(androidRuns, /--v1-signing-enabled\s+true/);
  assert.match(androidRuns, /--v2-signing-enabled\s+true/);
  assert.match(androidRuns, /--v3-signing-enabled\s+true/);
  assert.match(androidRuns, /0E:AD:62:9A/i, 'release.yml must verify canonical release keystore SHA-1 prefix 0E:AD:62:9A');

  // Single publish-release job holds contents: write, downloads artifacts, and runs softprops/action-gh-release@v3.0.6 once
  const pub = jobs['publish-release'];
  assert.equal(pub.permissions?.contents, 'write', 'publish-release is the sole job in release.yml with contents: write');
  assert.deepEqual([...(pub.needs || [])].sort(), ['build-android', 'build-windows']);
  const dlSteps = (pub.steps || []).filter(s => String(s.uses || '').startsWith('actions/download-artifact@'));
  assert.ok(dlSteps.length >= 1, 'publish-release must download build artifacts');
  const ghRelSteps = (pub.steps || []).filter(s => String(s.uses || '').startsWith('softprops/action-gh-release@'));
  assert.equal(ghRelSteps.length, 1, 'publish-release must run softprops/action-gh-release exactly once');
  assert.equal(ghRelSteps[0].with?.fail_on_unmatched_files, true, 'softprops/action-gh-release must set fail_on_unmatched_files: true');

  // No other workflow may upload release assets (single-publisher invariant)
  for (const { name, raw } of workflows) {
    if (name === 'release.yml') continue;
    assert.doesNotMatch(raw, /softprops\/action-gh-release/, `${name} must not invoke action-gh-release`);
    assert.doesNotMatch(raw, /\bgh\s+release\s+(upload|create)\b/, `${name} must not upload/create GitHub release assets`);
  }
});
