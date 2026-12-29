# Prvlar 0.10.0

Prvlar `0.10.0` reorganizes the codebase into domain modules, ships Study Notes (handwriting canvas + document scanner + unified OCR search), introduces Smarty's Lumina Orb icon, Play-Store-safe Guide Mode, 4-route intent router, and 3-layer safety/security pipeline, and fixes five critical reliability and UX bugs.

> **Pre-release notice:** Automated checks (syntax, lint, unit tests, public web/source builds) pass on this branch. Real-device Android APK and Windows installer smoke testing have not yet been run for `0.10.0`.

## Highlights

### 1. Modular codebase architecture & tooling
- Reorganized `src/` into domain directories: `core/`, `ai/`, `study/`, `exams/`, `code/`, `cloud/`, `notes/`, `ui/` (with `ui/views/`), and `styles/`.
- Split the former monolithic `src/main.js` into a 186-line boot entrypoint plus focused `src/ui/` modules (`context.js`, `modals.js`, `shell.js`, `actions.js`, `guide-overlay.js`) and 8 view modules (`code.js`, `home.js`, `more.js`, `notes.js`, `smarty.js`, `study.js`, `test.js`, `tools.js`).
- Split `src/style.css` into ordered `@import` stylesheets under `src/styles/` (`tokens.css`, `base.css`, `shell.css`, `views.css`, `themes.css`, `notes.css`) with zero `:is(` selectors for older WebView compatibility.
- Organized unit tests into `tests/{core,ai,study,exams,code,cloud,notes,ui,qa}/` with shared source helpers (`tests/helpers/sources.js`) and recursive runners (`scripts/check-syntax.mjs`, `scripts/run-tests.mjs`).
- Removed stray files and consolidated CI workflows under `.github/workflows/`.
- See `docs/superpowers/specs/2026-12-10-prvlar-code-organization-design.md` for the design specification.

### 2. Five critical bug fixes
1. **Deleted files stay deleted across sync** (`36c820c`): Persisted delete tombstones and pruned orphaned PDF blobs via `Dexie.ignoreTransaction` and `deleteDocumentData` so deleted documents never return after syncing.
2. **Welcome gate, sign-in & OAuth hardening** (`3f414e3`, `0847deb`): Fixed Welcome gate modal z-index layering, sign-in popup continuation after age confirmation, and exact OAuth `state` validation on implicit `/oauth` error callbacks across web, Electron (`electron/net-guard.cjs`), and Android (`GoogleDrivePlugin.java`).
3. **Keyboard-aware floating Smarty button** (`f31303b`): Added `keyboardState` tracking so the floating Smarty button glides upward when the on-screen keyboard opens instead of covering the composer or active inputs.
4. **PDF topic figures, garbled-font OCR, tables & math** (`4a4c207`, `c6cfb13`): Rendered PDF topic figures inline (batched per PDF load with failed-crop caching), added per-page OCR fallback to clean garbled-font pages, and improved table and math rendering.
5. **Unified problem, crash & AI answer reporting** (`d6c1a2b`, `6ac1753`): Unified report delivery with an offline retry queue and direct fallbacks, scoped tokens cleanly, preserved refusal handling, and escaped formulas safely.

### 3. Study Notes module (`9f7d4a9`, `d457357`)
- **Block-based storage & sync:** Added IndexedDB schema v7 (`studynotes` store) with local backups/restores, sync support, delete tombstones, and blob cleanup on removal (`removeStudyNote` deletes `pdfBlobId` and `imgBlobId`).
- **Subject organization:** Built-in tags for `Engineering Maths`, `Physics`, `EVS`, `Material Lab`, `Computer Science`, and `General`.
- **Handwriting canvas (`src/notes/freehand.js`, `src/notes/canvas.js`):** Variable-width pressure-sensitive wet/dry pen, highlighter, stroke and pixel erasers (with live preview and preserved masks), powered by `perfect-freehand` across four paper styles (`ruled`, `grid`, `dot`, `blank`).
- **Document scanner (`src/notes/scanner.js`, `src/notes/pdfgen.js`, `resources/android/java/AtlasScannerPlugin.java`):** Uses native Android ML Kit Document Scanner when available and falls back to offline canvas illumination smoothing, enhancement, and multi-page PDF generation on web/desktop.
- **Handwriting recognition & unified search (`src/notes/ink-ocr.js`, `src/notes/search.js`):** Optional native ML Kit Digital Ink bridge on Android with OCR fallback, plus search across typed text, recognized handwriting, and scanned PDF text.

### 4. Lumina Orb & Play-Store-safe Guide Mode (`ead339e`, `a817238`, `6679832`)
- **Lumina Orb:** New animated SVG character avatar (`smartyAvatarSVG` in `src/core/icons.js`) for Smarty across the floating button and chat UI.
- **Auto-Navigate / Guide Mode (`src/ai/guide.js`, `src/ui/guide-overlay.js`):** Multi-step DOM-only UI guidance (`POINT`, `CLICK`, `TYPE`, `SCROLL_DOWN`, `DONE`, capped at 12 steps) with zero native accessibility or screen-overlay permissions — keeping Android permissions Play-Store-safe.
- **Execution guardrails:** Destructive actions, secret/API-key/age inputs, and external payment/account links are never executed automatically; Guide Mode highlights the target and hands control back to the user.

### 5. Smarty 4-route intent router & 3-layer safety/security pipeline (`440f27e`, `fafcf0e`, `0fb5c8d`)
- **4-route intent router (`src/ai/router.js`):** Classifies requests into `HUMAN_SAFETY_BLOCK`, `APP_SECURITY_BLOCK`, `APP_AND_DOCS` (grounded in your imported documents with `userId` RAG isolation and the bundled public `app_info.md` guide), or `HUMAN_INTELLIGENCE` (general study reasoning).
- **3-layer safety & security pipeline (`src/ai/safety.js`):**
  1. Provider-side safety thresholds (`GOOGLE_SAFETY_SETTINGS`) and uniform safety-block handling.
  2. Immediate crisis detection returning structured helpline contacts (**Tele-MANAS 14416**, **iCall 9152987821**, **988**) rendered in a dedicated helpline card, plus high-risk educational guardrails (no medical diagnosis/prescriptions, dangerous DIY instructions, or binding legal/tax/financial advice).
  3. Regex-based output redaction stripping API keys, OAuth tokens, JWTs, local filesystem paths, and internal prompt tags before display.
- **Additional UI polish (`0fb5c8d`):** Fixed crisis helpline card field rendering, gated `smEvRun('ask')` to run intent classification before consent/key prompts, cleaned scan blobs on deletion, and restored the Windows PC Electron label in Settings.

## Compatibility & Privacy
- Keeps Play-Store-safe Android permissions only (no Accessibility Service or overlay permissions added).
- Keeps public build hygiene clean via `scripts/check-public.mjs` (only the designated public privacy/grievance contact `vanshbahamanwa021430@gmail.com` is permitted).
- Maintains zero `:is(` selectors in `src/styles/*.css` for older WebView compatibility.
- Uses neutral wording for AI capabilities (built-in AI assistant / Smarty / online AI).

## Verification Status
- `npm run check` — **PASS** (exit `0`, `Syntax OK: 177 files checked.`)
- `npm run lint` — **PASS** (exit `0`, `0 errors, 13 warnings`)
- `npm test` — **PASS** (exit `0`, `417/417` passed, `0` failed; 5 updated test-fixture files re-verified `35/35` passed)
- `npm run build` — **PASS** (exit `0`, built in `42.09s`, `Public build clean: 206 files scanned`)
- `npm run build:web` — **PASS** (exit `0`, built in `32.93s`, `Public build clean: 206 files scanned`)
- `npm run check:source` — **PASS** (exit `0`, `Public build clean: 266 files scanned`)
- Real-device Android APK install: **NOT YET RUN**
- Windows installer smoke test: **NOT YET RUN**
