import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readRepoFile } from '../helpers/sources.js';
import { matchSections } from '../../src/ai/aimap.js';

const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
const { db, syncFlags, syncLocalTables, applySyncDiff, saveBlob, getBlob, saveDocument, deleteDocumentData } = await import('../../src/core/storage.js');
const { mergeSnapshots, diffForLocal, drive } = await import('../../src/cloud/sync.js');
const { syncBlobs } = await import('../../src/cloud/cloud.js');

function mockBlobDrive() {
  const files = new Map();
  let seq = 0;
  const removed = [];
  const parseMultipart = body => {
    const parts = body.split(/--ka[a-z0-9]+/).filter(p => p.includes('\r\n\r\n'));
    const get = p => p.split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n$/, '');
    return { meta: JSON.parse(get(parts[0])), data: get(parts[1]) };
  };
  const fetchImpl = async (url, o = {}) => {
    const u = new URL(url), m = o.method || 'GET';
    const res = (status, body) => ({ ok: status < 300, status, json: async () => body });
    if (m === 'GET' && u.pathname === '/drive/v3/files') {
      return res(200, { files: [...files.values()].map(({ id, name, size }) => ({ id, name, size })) });
    }
    const id = u.pathname.split('/').pop();
    if (m === 'GET') return files.has(id) ? res(200, JSON.parse(files.get(id).data)) : res(404, {});
    if (m === 'POST') {
      const { meta, data } = parseMultipart(o.body);
      const f = { id: 'bf' + ++seq, name: meta.name, data, size: data.length };
      files.set(f.id, f);
      return res(200, { id: f.id, size: String(f.size) });
    }
    if (m === 'DELETE') {
      removed.push(files.get(id)?.name || id);
      files.delete(id);
      return { ok: true, status: 204 };
    }
    return res(400, {});
  };
  return { files, removed, client: drive('tok', fetchImpl) };
}

test('single-table db.documents.delete writes a tombstone via Dexie.ignoreTransaction', async () => {
  const changed = [];
  syncFlags.onChange = t => changed.push(t);
  try {
    await db.documents.put({ id: 'd-hook', name: 'hook.md', created: 10, sections: [{ ref: 'A', text: 'hello' }] });
    await db.documents.delete('d-hook');
    await new Promise(r => setTimeout(r, 40));
    const tomb = await db.tombs.get('documents:d-hook');
    assert.ok(tomb && tomb.at > 0, 'tombstone must be persisted');
    assert.ok(changed.includes('documents'), 'syncFlags.onChange should fire after delete');
  } finally {
    syncFlags.onChange = null;
  }
});

test('deleteDocumentData removes doc, cards, settings, PDF blob, and prevents remote sync resurrection', async () => {
  await db.documents.put({ id: 'd-sync', name: 'notes.pdf', created: 100, sections: [{ ref: 'Page 1', text: 'body' }] });
  await db.documents.put({ id: 'd-keep', name: 'keep.md', created: 101, sections: [{ ref: 'A', text: 'stay' }] });
  const docRow = await db.documents.get('d-sync');
  await db.cards.put({ id: 'c-sync', documentId: 'd-sync', front: 'Q', back: 'A', due: 1 });
  await db.settings.put({ key: 'chat::d-sync', value: [{ role: 'user', text: 'hi' }] });
  await db.settings.put({ key: 'explain::d-sync::s0', value: 'explanation' });
  await db.settings.put({ key: 'ask::d-sync::s0', value: [{ role: 'user', text: 'q' }] });
  await db.settings.put({ key: 'explain::d-keep::s0', value: 'keep explanation' });
  await saveBlob('pdf:d-sync', new Uint8Array([1, 2, 3]));

  // Simulate cloud snapshot taken before deletion
  const remoteBeforeDelete = {
    format: 'prvlar-sync',
    version: 1,
    at: docRow._u,
    tables: {
      documents: { rows: [docRow], tombs: {} },
      cards: { rows: [await db.cards.get('c-sync')], tombs: {} },
      settings: {
        rows: [
          await db.settings.get('chat::d-sync'),
          await db.settings.get('explain::d-sync::s0'),
          await db.settings.get('ask::d-sync::s0')
        ],
        tombs: {}
      }
    },
    prefs: {}
  };

  await new Promise(r => setTimeout(r, 5));
  await deleteDocumentData('d-sync');
  assert.equal(await getBlob('pdf:d-sync'), undefined);
  assert.ok((await db.tombs.get('documents:d-sync'))?.at > docRow._u);
  assert.ok((await db.tombs.get('cards:c-sync'))?.at > 0);
  assert.ok((await db.tombs.get('settings:chat::d-sync'))?.at > 0);
  assert.ok((await db.tombs.get('settings:explain::d-sync::s0'))?.at > 0);
  assert.ok((await db.tombs.get('settings:ask::d-sync::s0'))?.at > 0);

  const localAfter = { format: 'prvlar-sync', version: 1, at: Date.now(), tables: await syncLocalTables(), prefs: {} };
  const merged = mergeSnapshots(localAfter, remoteBeforeDelete);
  const diff = diffForLocal(localAfter, merged);
  await applySyncDiff(diff.put, diff.del, Object.fromEntries(Object.entries(merged.tables).map(([t, v]) => [t, v.tombs])));

  assert.equal(await db.documents.get('d-sync'), undefined, 'deleted document must NOT come back after sync');
  assert.equal(await db.cards.get('c-sync'), undefined);
  assert.equal(await db.settings.get('chat::d-sync'), undefined);
  assert.equal(await db.settings.get('explain::d-sync::s0'), undefined);
  assert.equal(await db.settings.get('ask::d-sync::s0'), undefined);
  assert.ok(await db.documents.get('d-keep'));
  assert.equal((await db.settings.get('explain::d-keep::s0'))?.value, 'keep explanation');
});

test('syncBlobs prunes remote blob-pdf:<id>.json when docTombs[id] exists and skips uploading tombstoned local blobs', async () => {
  await db.blobs.clear();
  const D = mockBlobDrive();
  await D.client.create('blob-pdf:d-pruned.json', { id: 'pdf:d-pruned', b64: btoa('ABC') });
  await D.client.create('blob-pdf:d-remote-ok.json', { id: 'pdf:d-remote-ok', b64: btoa('XYZ') });
  await saveBlob('pdf:d-local-tomb', new Uint8Array([9, 8, 7]));
  await saveBlob('pdf:d-local-ok', new Uint8Array([4, 5, 6]));

  await syncBlobs(D.client, { 'd-pruned': 500, 'd-local-tomb': 500 });

  const cloudNames = [...D.files.values()].map(f => f.name).sort();
  assert.ok(D.removed.includes('blob-pdf:d-pruned.json'), 'remote tombstoned PDF blob must be deleted from Drive');
  assert.equal(await getBlob('pdf:d-pruned'), undefined, 'remote tombstoned PDF blob must not be downloaded');
  assert.ok(!cloudNames.includes('blob-pdf:d-local-tomb.json'), 'local tombstoned PDF blob must not be uploaded');
  assert.equal(await getBlob('pdf:d-local-tomb'), undefined, 'local tombstoned PDF blob must be pruned');
  assert.deepEqual(cloudNames, ['blob-pdf:d-local-ok.json', 'blob-pdf:d-remote-ok.json']);
  assert.deepEqual([...(await getBlob('pdf:d-remote-ok'))], [88, 89, 90]);
});

test('setStructure does not resurrect a deleted document and deleteDoc calls deleteDocumentData', async () => {
  const mainSrc = readRepoFile('src/ui/views/study.js');
  const start = mainSrc.indexOf('export async function setStructure(');
  const end = mainSrc.indexOf('\nexport async function deleteDoc(');
  assert.ok(start > 0 && end > start, 'setStructure found in src/ui/views/study.js');
  const fnSrc = mainSrc.slice(start, end).replace(/^export /, '').trim();
  const state = { notes: {}, visited: {}, explain: {}, asks: {}, docs: [] };
  const setStructure = new Function('db', 'saveDocument', 'matchSections', 'state', 'persistNotes', 'writeJSON', `return (${fnSrc});`)(
    db, saveDocument, matchSections, state, () => {}, () => {}
  );

  const staleDoc = { id: 'd-stale', name: 'stale.md', created: 200, sections: [{ ref: 'Intro', text: 'hello world' }] };
  await saveDocument(staleDoc);
  if (typeof deleteDocumentData === 'function') await deleteDocumentData('d-stale');
  else await db.documents.delete('d-stale');

  await setStructure(staleDoc, [{ ref: 'Topic 1', text: 'hello world' }], { mapBy: 'ai' });
  assert.equal(await db.documents.get('d-stale'), undefined, 'setStructure must not resurrect a deleted document');

  const liveDoc = { id: 'd-live', name: 'live.md', created: 201, sections: [{ ref: 'Intro', text: 'keep me' }] };
  await saveDocument(liveDoc);
  state.docs = [liveDoc];
  await setStructure(liveDoc, [{ ref: 'Chapter 1', text: 'keep me' }], { mapBy: 'ai' });
  assert.equal((await db.documents.get('d-live'))?.mapBy, 'ai');

  const delStart = mainSrc.indexOf('async function deleteDoc(');
  const delBody = mainSrc.slice(delStart, mainSrc.indexOf('\n}', delStart) + 2);
  assert.match(delBody, /await\s+deleteDocumentData\(id\)/, 'deleteDoc must delegate to deleteDocumentData(id)');
});
