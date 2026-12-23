---
trigger: glob
globs: "src/**/*.js, src/**/*.ts, tests/**/*"
description: Dexie schema migration, append-only reviewLogs, backup round-trip, full wipe, and fake-indexeddb testing invariants.
---

# Dexie Schema, Storage & Migration Rules

1. **Immutable Version History:**
   - Never alter, reorder, or delete an existing `db.version(N).stores(...)` declaration in `src/storage.js` (versions `1` through `6` are shipped in the wild).
   - Every schema evolution MUST append `db.version(N + 1).stores({ ...allExistingTables, ...newOrUpdatedIndexes })` with an idempotent `.upgrade(tx => ...)` callback whenever existing rows require backfill or normalization.
   - Preserve legacy SM-2 columns (`due`, `interval`, `ease`, `reps`, `lapses`, `last`) untouched when adding FSRS-6 fields so `schedulerMode` rollback (`'fsrs6' <-> 'sm2'`) is non-destructive.

2. **Strictly Append-Only `reviewLogs`:**
   - `reviewLogs` is an immutable, append-only learning event ledger. Application code must never `update`, `put`-overwrite, or delete individual `reviewLogs` rows during normal study, undo-free grading, or scheduler switches.
   - Deletions from `reviewLogs` are permitted **only** on:
     1. Explicit user erasure (`"Delete all data"` / `wipeDevice()` or cloud data deletion),
     2. User-confirmed full deck/progress reset (after an explicit backup warning), or
     3. Documented finite retention TTL expiry if configured by the user.
   - Every review event must carry a globally unique `reviewUid` so repeated backup imports deduplicate idempotently without double-counting reviews, streaks, or FSRS history.
   - Stamp `localDay` (`'YYYY-MM-DD'`) using the device's **local** timezone (never UTC).

3. **Atomic Transactions:**
   - Card state updates and `reviewLogs` insertion (plus daily counter bumps where applicable) must execute inside a single `db.transaction('rw', ...)` with duplicate-tap protection so partial writes cannot occur on crash or rapid double-taps.

4. **Encrypted Backup & Full-Wipe Completeness:**
   - Every new Dexie table or persisted preference key must:
     - Round-trip cleanly through `exportAll()` / `importAll()` (and encrypted backups using a 12+ character AES-GCM passphrase),
     - Participate cleanly in Drive `appDataFolder` sync (or have an explicit, documented size/chunking strategy), and
     - Be completely cleared by `"Delete all data"` (`wipeDevice()`) in both signed-in and signed-out states.

5. **Mandatory `fake-indexeddb` Migration & Edge-Case Tests:**
   - Unit test every `db.version(N + 1)` upgrade and storage helper in Node using `fake-indexeddb` against realistic legacy `v0.9.10` fixtures, explicitly covering:
     - Documents whose sections lack `ref` / labels,
     - Pre-FSRS SM-2 cards (`reps === 0` and `reps > 0`),
     - Transaction rollback atomicity on injected errors,
     - Midnight local-timezone rollover (e.g. IST `UTC+05:30`),
     - Idempotent double-import deduplication (`reviewUid`), and
     - Complete erasure via `wipeDevice()`.
