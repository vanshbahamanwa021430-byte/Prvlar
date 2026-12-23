// Append-only reviewLogs ledger (Milestone 0.1). Anchors SM-2, FSRS-6 and Smarty learning telemetry.
import { db, reviewLogEraseFlags } from '../storage.js';
import { DAY, review as sm2Review, startOfDay, qualityToRating, cardStateBefore } from '../srs.js';
import { uuid } from '../platform.js';

export const SOURCE_TYPES = ['flashcard', 'exam_mistake', 'exam_item', 'blurt', 'tutor_check'];
export const SCHEDULERS = ['sm2', 'fsrs6', 'manual'];
export const MAX_ANSWER_TIME_MS = 60000;
export const SM2_SCHEDULER_VERSION = 'sm2-v0.9.10';

const SOURCE_SET = new Set(SOURCE_TYPES);
const SCHED_SET = new Set(SCHEDULERS);
const inFlightCards = new Set();

const pad2 = n => String(n).padStart(2, '0');

// Formats epoch ms into 'YYYY-MM-DD' in the device's LOCAL timezone (never UTC toISOString()).
// An explicit tzOffsetMinutes (e.g. +330 for IST UTC+05:30) can be passed for deterministic timezone tests.
export function formatLocalDay(epochMs = Date.now(), tzOffsetMinutes = null) {
  const ts = Number(epochMs);
  if (!Number.isFinite(ts)) throw Error('Invalid review timestamp.');
  if (typeof tzOffsetMinutes === 'number' && Number.isFinite(tzOffsetMinutes)) {
    const shifted = new Date(ts + tzOffsetMinutes * 60000);
    return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
  }
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function sanitizeReviewLogRow(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const reviewUid = String(raw.reviewUid || '').trim();
  const cardId = String(raw.cardId || '').trim();
  const reviewedAt = Number(raw.reviewedAt);
  if (!reviewUid || !cardId || !Number.isFinite(reviewedAt)) return null;
  const sourceType = SOURCE_SET.has(raw.sourceType) ? raw.sourceType : 'flashcard';
  const scheduler = SCHED_SET.has(raw.scheduler) ? raw.scheduler : 'sm2';
  const rating = [1, 2, 3, 4].includes(Number(raw.rating)) ? Number(raw.rating) : 3;
  const stateBefore = [0, 1, 2, 3].includes(Number(raw.stateBefore)) ? Number(raw.stateBefore) : 0;
  const hintTier = [0, 1, 2, 3].includes(Number(raw.hintTier)) ? Number(raw.hintTier) : 0;
  const conf = raw.preSubmitConfidence == null ? null : Number(raw.preSubmitConfidence);
  const preSubmitConfidence = conf != null && Number.isFinite(conf) ? Math.min(1, Math.max(0, conf)) : null;
  const numOrNull = v => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));
  return {
    reviewUid,
    cardId,
    deckId: String(raw.deckId ?? ''),
    sourceType,
    reviewedAt,
    localDay: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.localDay || '')) ? String(raw.localDay) : formatLocalDay(reviewedAt),
    rating,
    scheduler,
    schedulerVersion: String(raw.schedulerVersion || SM2_SCHEDULER_VERSION).slice(0, 40),
    stateBefore,
    elapsedDays: Math.max(0, Number(raw.elapsedDays) || 0),
    scheduledDays: Math.max(0, Number(raw.scheduledDays) || 0),
    elapsedMs: Math.max(0, Math.round(Number(raw.elapsedMs) || 0)),
    answerTimeMs: Math.min(MAX_ANSWER_TIME_MS, Math.max(0, Math.round(Number(raw.answerTimeMs) || 0))),
    stabilityBefore: numOrNull(raw.stabilityBefore),
    difficultyBefore: numOrNull(raw.difficultyBefore),
    retrievabilityBefore: numOrNull(raw.retrievabilityBefore),
    assisted: Boolean(raw.assisted),
    hintTier,
    attemptChars: Math.max(0, Math.round(Number(raw.attemptChars) || 0)),
    revealedFull: raw.revealedFull !== undefined ? Boolean(raw.revealedFull) : true,
    preSubmitConfidence,
    examModeId: raw.examModeId == null || raw.examModeId === '' ? null : String(raw.examModeId).slice(0, 80)
  };
}

// Atomically updates a card via SM-2 (or a supplied scheduler step), appends one immutable reviewLogs row,
// and increments the local-day review counter inside a single Dexie read-write transaction.
export async function recordCardReview({
  card,
  quality,
  rating: explicitRating = null,
  now = Date.now(),
  tzOffsetMinutes = null,
  answerTimeMs = 0,
  sourceType = 'flashcard',
  scheduler = 'sm2',
  schedulerVersion = SM2_SCHEDULER_VERSION,
  nextCard: providedNextCard = null,
  assisted = false,
  hintTier = 0,
  attemptChars = 0,
  revealedFull = true,
  preSubmitConfidence = null,
  examModeId = null,
  reviewUid = ''
} = {}) {
  if (!card || !card.id) throw Error('A valid card with id is required to record a review.');
  if (!SOURCE_SET.has(sourceType)) throw Error('Invalid review sourceType: ' + sourceType);
  if (!SCHED_SET.has(scheduler)) throw Error('Invalid review scheduler: ' + scheduler);
  const lockKey = String(card.id);
  if (inFlightCards.has(lockKey)) throw Error('Review already in progress for card ' + lockKey);
  inFlightCards.add(lockKey);

  try {
    const next = providedNextCard || sm2Review(card, quality, now);
    const rating = explicitRating != null && [1, 2, 3, 4].includes(Number(explicitRating))
      ? Number(explicitRating)
      : qualityToRating(quality);
    const stateBefore = cardStateBefore(card);
    const elapsedMs = card.last ? Math.max(0, Math.round(now - card.last)) : 0;
    const elapsedDays = card.last ? Math.max(0, Math.round(((now - card.last) / DAY) * 1000) / 1000) : 0;
    const scheduledDays = next.interval != null
      ? Math.max(0, Number(next.interval) || 0)
      : Math.max(0, Math.round((startOfDay(next.due) - startOfDay(now)) / DAY));
    const localDay = formatLocalDay(now, tzOffsetMinutes);

    const row = sanitizeReviewLogRow({
      reviewUid: reviewUid || uuid(),
      cardId: card.id,
      deckId: card.documentId || '',
      sourceType,
      reviewedAt: now,
      localDay,
      rating,
      scheduler,
      schedulerVersion,
      stateBefore,
      elapsedDays,
      scheduledDays,
      elapsedMs,
      answerTimeMs,
      stabilityBefore: card.stability ?? null,
      difficultyBefore: card.difficulty ?? null,
      retrievabilityBefore: card.retrievability ?? null,
      assisted,
      hintTier,
      attemptChars,
      revealedFull,
      preSubmitConfidence,
      examModeId
    });

    let savedLog = null;
    await db.transaction('rw', [db.cards, db.reviewLogs, db.days], async () => {
      await db.cards.put(next);
      const id = await db.reviewLogs.add(row);
      savedLog = Object.freeze({ id, ...row });
      const dayRow = (await db.days.get(localDay)) || { day: localDay };
      dayRow.reviews = (dayRow.reviews || 0) + 1;
      dayRow.correct = (dayRow.correct || 0) + (rating >= 2 ? 1 : 0);
      await db.days.put(dayRow);
    });
    return { card: next, log: savedLog };
  } finally {
    inFlightCards.delete(lockKey);
  }
}

// Read-only query helper over reviewLogs using compound indexes when available.
export async function queryReviewLogs({ cardId = null, deckId = null, localDay = null, sourceType = null, since = null, until = null, limit = 0 } = {}) {
  let rows;
  if (cardId != null) {
    const lo = since != null ? Number(since) : -Infinity;
    const hi = until != null ? Number(until) : Infinity;
    rows = await db.reviewLogs.where('[cardId+reviewedAt]').between([String(cardId), lo], [String(cardId), hi], true, true).toArray();
  } else if (localDay != null && sourceType != null) {
    rows = await db.reviewLogs.where('[localDay+sourceType]').equals([String(localDay), String(sourceType)]).toArray();
  } else if (localDay != null) {
    rows = await db.reviewLogs.where('localDay').equals(String(localDay)).toArray();
  } else if (deckId != null) {
    rows = await db.reviewLogs.where('deckId').equals(String(deckId)).toArray();
  } else if (sourceType != null) {
    rows = await db.reviewLogs.where('sourceType').equals(String(sourceType)).toArray();
  } else {
    rows = await db.reviewLogs.orderBy('reviewedAt').toArray();
  }

  const filtered = rows.filter(r =>
    (cardId == null || r.cardId === String(cardId)) &&
    (deckId == null || r.deckId === String(deckId)) &&
    (localDay == null || r.localDay === String(localDay)) &&
    (sourceType == null || r.sourceType === String(sourceType)) &&
    (since == null || r.reviewedAt >= Number(since)) &&
    (until == null || r.reviewedAt <= Number(until))
  ).sort((a, b) => (a.reviewedAt - b.reviewedAt) || ((a.id || 0) - (b.id || 0)));

  const sliced = limit > 0 ? filtered.slice(-limit) : filtered;
  return sliced.map(r => Object.freeze({ ...r }));
}

export async function exportReviewLogsJsonl(filter = {}) {
  const rows = await queryReviewLogs(filter);
  return rows.map(r => JSON.stringify(r)).join('\n');
}

// Explicit user-confirmed full reset or TTL expiry helper (the only permitted deletion paths besides wipeDevice).
export async function clearReviewLogsOnConfirmedReset() {
  reviewLogEraseFlags.allowing = true;
  try { await db.reviewLogs.clear(); }
  finally { reviewLogEraseFlags.allowing = false; }
}
