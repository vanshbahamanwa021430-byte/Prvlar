import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import Dexie from 'dexie';

const makeStore = () => {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
    clear: () => m.clear(),
    get size() { return m.size; }
  };
};
globalThis.localStorage = makeStore();
globalThis.sessionStorage = makeStore();

test('Milestone 0.1 — legacy v0.9.10 (Dexie v6) database upgrades cleanly to v7 with reviewLogs while keeping missing-ref docs and SM-2 cards intact', async () => {
  // Seed a realistic legacy v0.9.10 v6 database BEFORE importing storage.js (which opens DB_NAME at v7).
  const legacy = new Dexie('prvlar-personal-v2');
  legacy.version(6).stores({
    documents: 'id,created', attempts: 'id,documentId,submittedAt', settings: 'key',
    cards: 'id,documentId,due', sessions: 'id,documentId,day', plans: 'id,kind,date',
    days: 'day', profiles: 'id,kind', traces: 'id,kind,at', blobs: 'id', tombs: 'id,t'
  });
  await legacy.open();
  await legacy.documents.put({
    id: 'doc-legacy',
    name: 'Mechanics.pdf',
    created: 1700000000000,
    // v0.9.10 regression fixture: section missing ref and title
    sections: [{ text: 'Unlabeled legacy section content' }, { ref: 'Page 2', title: 'Statics', text: 'Sum of forces is zero.' }]
  });
  await legacy.cards.bulkPut([
    { id: 'c-new', documentId: 'doc-legacy', nodeId: null, front: 'Define statics', back: 'Equilibrium of bodies', source: '', origin: 'manual', created: 1700000000000, due: 1700000000000, interval: 0, ease: 2.5, reps: 0, lapses: 0, last: 0 },
    { id: 'c-mat', documentId: 'doc-legacy', nodeId: 's1', front: 'Newton 1st law', back: 'Inertia', source: 'Page 2', origin: 'ai', created: 1700000000000, due: 1700518400000, interval: 6, ease: 2.6, reps: 2, lapses: 1, last: 1700000000000 }
  ]);
  legacy.close();

  const { db } = await import('../src/storage.js');
  await db.open();
  assert.equal(db.verno, 7);
  assert.ok(db.tables.some(t => t.name === 'reviewLogs'), 'reviewLogs table exists in v7');

  const doc = await db.documents.get('doc-legacy');
  assert.equal(doc.sections.length, 2);
  assert.equal(doc.sections[0].ref, undefined);
  assert.equal(doc.sections[0].text, 'Unlabeled legacy section content');

  const mature = await db.cards.get('c-mat');
  assert.equal(mature.interval, 6);
  assert.equal(mature.ease, 2.6);
  assert.equal(mature.reps, 2);
  assert.equal(mature.lapses, 1);
  assert.equal(await db.reviewLogs.count(), 0);
});

test('Milestone 0.1 — recordCardReview writes SM-2 card update, days counter, and complete reviewLogs row atomically without altering SM-2 math', async () => {
  const { db } = await import('../src/storage.js');
  const { newCard, review } = await import('../src/srs.js');
  const { recordCardReview, queryReviewLogs } = await import('../src/srs/reviewLogs.js');

  const t0 = new Date(2026, 11, 23, 10, 30, 0).getTime();
  const c0 = newCard({ id: 'c-sm2-1', documentId: 'doc-legacy', nodeId: 's1', front: 'Q1', back: 'A1' }, t0);
  await db.cards.put(c0);

  // Verify untouched SM-2 math against pure review()
  const expectedGood = review(c0, 4, t0);
  const res1 = await recordCardReview({
    card: c0,
    quality: 4,
    now: t0,
    answerTimeMs: 95400, // exceeds 60s cap -> must clamp to 60000
    sourceType: 'flashcard',
    assisted: true,
    hintTier: 2,
    attemptChars: 18,
    revealedFull: true,
    preSubmitConfidence: 0.75,
    examModeId: 'jee-main'
  });

  const stripSyncStamp = ({ _u, ...rest }) => rest;
  assert.deepEqual(stripSyncStamp(res1.card), stripSyncStamp(expectedGood), 'SM-2 card state is 100% identical to pure review()');
  assert.ok(res1.card._u >= c0._u, 'Drive sync _u timestamp advances inside transaction');
  assert.deepEqual(await db.cards.get('c-sm2-1'), res1.card);

  const logs = await queryReviewLogs({ cardId: 'c-sm2-1' });
  assert.equal(logs.length, 1);
  const log = logs[0];
  assert.equal(typeof log.id, 'number');
  assert.ok(typeof log.reviewUid === 'string' && log.reviewUid.length >= 16);
  assert.equal(log.cardId, 'c-sm2-1');
  assert.equal(log.deckId, 'doc-legacy');
  assert.equal(log.sourceType, 'flashcard');
  assert.equal(log.reviewedAt, t0);
  assert.equal(log.localDay, '2026-12-23');
  assert.equal(log.rating, 3); // Good -> 3
  assert.equal(log.scheduler, 'sm2');
  assert.equal(log.schedulerVersion, 'sm2-v0.9.10');
  assert.equal(log.stateBefore, 0); // New
  assert.equal(log.elapsedDays, 0);
  assert.equal(log.scheduledDays, 2); // v0.9.10 Good on new card = 2d
  assert.equal(log.elapsedMs, 0);
  assert.equal(log.answerTimeMs, 60000); // capped at 60000ms
  assert.equal(log.stabilityBefore, null);
  assert.equal(log.difficultyBefore, null);
  assert.equal(log.retrievabilityBefore, null);
  assert.equal(log.assisted, true);
  assert.equal(log.hintTier, 2);
  assert.equal(log.attemptChars, 18);
  assert.equal(log.revealedFull, true);
  assert.equal(log.preSubmitConfidence, 0.75);
  assert.equal(log.examModeId, 'jee-main');

  // Review #2 (Again -> rating 1, stateBefore 2 Review -> lapses=1) and Review #3 (Hard from Relearning -> stateBefore 3, rating 2)
  const t1 = t0 + 2 * 864e5;
  const res2 = await recordCardReview({ card: res1.card, quality: 1, now: t1, answerTimeMs: 4200, sourceType: 'exam_mistake' });
  assert.equal(res2.log.stateBefore, 2);
  assert.equal(res2.log.rating, 1);
  assert.equal(res2.log.elapsedDays, 2);
  assert.equal(res2.log.scheduledDays, 0);

  const t2 = t1 + 15 * 60000;
  const res3 = await recordCardReview({ card: res2.card, quality: 3, now: t2, answerTimeMs: 5100, sourceType: 'blurt' });
  assert.equal(res3.log.stateBefore, 3); // Relearning (last > 0, reps === 0, lapses > 0)
  assert.equal(res3.log.rating, 2); // Hard -> 2
  assert.equal(res3.log.scheduledDays, 1); // v0.9.10 Hard = 1d
});

test('Milestone 0.1 — transaction rollback atomicity, append-only immutability, and double-tap protection', async () => {
  const { db } = await import('../src/storage.js');
  const { newCard } = await import('../src/srs.js');
  const { recordCardReview, queryReviewLogs } = await import('../src/srs/reviewLogs.js');

  const t0 = new Date(2026, 11, 20, 9, 0, 0).getTime();
  const c = newCard({ id: 'c-atomic', documentId: 'doc-legacy', front: 'Atomic Q', back: 'Atomic A' }, t0);
  await db.cards.put(c);

  const first = await recordCardReview({ card: c, quality: 4, now: t0, reviewUid: 'fixed-uid-0001' });
  assert.equal((await db.cards.get('c-atomic')).reps, 1);

  // Forcing a duplicate unique reviewUid inside recordCardReview must abort the Dexie transaction and roll back card + days!
  const dayBefore = await db.days.get('2026-12-20');
  await assert.rejects(
    recordCardReview({ card: first.card, quality: 5, now: t0 + 864e5, reviewUid: 'fixed-uid-0001' })
  );
  const cardAfterFail = await db.cards.get('c-atomic');
  assert.equal(cardAfterFail.reps, 1, 'Card update rolled back when reviewLogs insert failed');
  assert.deepEqual(await db.days.get('2026-12-20'), dayBefore, 'Day counter unchanged on failed transaction');

  // Double-tap protection: two concurrent reviews on the same card at the same instant only commit once
  const cTap = newCard({ id: 'c-tap', documentId: 'doc-legacy', front: 'Tap Q', back: 'Tap A' }, t0);
  await db.cards.put(cTap);
  const [rA, rB] = await Promise.allSettled([
    recordCardReview({ card: cTap, quality: 4, now: t0 + 5000 }),
    recordCardReview({ card: cTap, quality: 4, now: t0 + 5050 })
  ]);
  const fulfilled = [rA, rB].filter(r => r.status === 'fulfilled');
  assert.equal(fulfilled.length, 1, 'Concurrent double-tap commits exactly once');
  assert.equal((await queryReviewLogs({ cardId: 'c-tap' })).length, 1);

  // Append-only enforcement: direct update or single-row delete on db.reviewLogs must fail
  const [existing] = await queryReviewLogs({ cardId: 'c-tap' });
  await assert.rejects(db.reviewLogs.update(existing.id, { rating: 4 }), /append-only/i);
  await assert.rejects(db.reviewLogs.delete(existing.id), /append-only/i);
});

test('Milestone 0.1 — midnight IST (+05:30) localDay rollover never leaks UTC date', async () => {
  const { db } = await import('../src/storage.js');
  const { newCard } = await import('../src/srs.js');
  const { formatLocalDay, recordCardReview, queryReviewLogs } = await import('../src/srs/reviewLogs.js');

  // 2026-12-23T18:45:00.000Z === 2026-12-24 00:15:00 IST (+05:30 = +330 min)
  const istPostMidnight = Date.parse('2026-12-23T18:45:00.000Z');
  assert.equal(new Date(istPostMidnight).toISOString().slice(0, 10), '2026-12-23');
  assert.equal(formatLocalDay(istPostMidnight, 330), '2026-12-24');

  // 2026-12-23T18:15:00.000Z === 2026-12-23 23:45:00 IST (+330 min)
  const istPreMidnight = Date.parse('2026-12-23T18:15:00.000Z');
  assert.equal(formatLocalDay(istPreMidnight, 330), '2026-12-23');

  const c = newCard({ id: 'c-ist', documentId: null, front: 'IST Q', back: 'IST A' }, istPreMidnight);
  await db.cards.put(c);
  const { log } = await recordCardReview({ card: c, quality: 5, now: istPostMidnight, tzOffsetMinutes: 330, sourceType: 'tutor_check' });
  assert.equal(log.localDay, '2026-12-24');
  assert.equal(log.deckId, ''); // null documentId normalized to empty string for IndexedDB indexability

  const byDayAndSource = await queryReviewLogs({ localDay: '2026-12-24', sourceType: 'tutor_check' });
  assert.equal(byDayAndSource.length, 1);
  assert.equal(byDayAndSource[0].cardId, 'c-ist');
  assert.equal((await db.days.get('2026-12-24')).reviews, 1);
});

test('Milestone 0.1 — JSONL export, encrypted backup (12+ char passphrase) idempotent double-import dedupe, and signed-in/signed-out wipeDevice', async () => {
  const { db, exportAll, importAll, wipeDevice } = await import('../src/storage.js');
  const { encryptJSON, decryptJSON } = await import('../src/sync.js');
  const { newCard } = await import('../src/srs.js');
  const { recordCardReview, exportReviewLogsJsonl } = await import('../src/srs/reviewLogs.js');

  const countBefore = await db.reviewLogs.count();
  assert.ok(countBefore >= 4);

  const jsonl = await exportReviewLogsJsonl();
  const parsedLines = jsonl.trim().split('\n').map(l => JSON.parse(l));
  assert.equal(parsedLines.length, countBefore);
  assert.ok(parsedLines.every(r => r.reviewUid && r.cardId && r.localDay));

  // Encrypted backup with 12+ character passphrase
  const pass = 'prvlar-12char-passphrase!';
  const rawBackup = await exportAll();
  assert.equal(rawBackup.reviewLogs.length, countBefore);
  const encrypted = await encryptJSON(rawBackup, pass, 2000);

  // Simulate signed-in state in localStorage, then full wipeDevice()
  localStorage.setItem('prvlar-sync-account', JSON.stringify({ email: 'student@example.com' }));
  await wipeDevice();
  assert.equal(await db.reviewLogs.count(), 0);
  assert.equal(await db.cards.count(), 0);
  assert.equal(await db.documents.count(), 0);
  assert.equal(localStorage.getItem('prvlar-sync-account'), null);

  // Add one fresh local review on clean device (gets id: 1) BEFORE restoring backup so auto-increment id=1 collides
  const localCard = newCard({ id: 'c-local-only', front: 'Local', back: 'Only' }, 1701000000000);
  await db.cards.put(localCard);
  await recordCardReview({ card: localCard, quality: 4, now: 1701000010000, sourceType: 'exam_item' });
  assert.equal(await db.reviewLogs.count(), 1);

  // Restore encrypted backup TWICE -> must keep local review AND deduplicate backup rows by reviewUid
  const decrypted = await decryptJSON(encrypted, pass);
  await importAll(structuredClone(decrypted));
  await importAll(structuredClone(decrypted));

  assert.equal(await db.reviewLogs.count(), countBefore + 1, 'Double import dedupes by reviewUid and never overwrites local rows');

  // Signed-out wipeDevice() clears everything again
  await wipeDevice();
  for (const t of db.tables) assert.equal(await t.count(), 0, `${t.name} wiped`);
});
