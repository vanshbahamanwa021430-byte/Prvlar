# Prvlar Bug Fixes, Study Notes Module & Full Modular Reorganization — Design

**Date:** 2026-12-11  
**Base branch:** `hotfix/0.9.10` (commit `6c7a9b3`, 9 commits ahead of `main`)  
**Target:** Fix all 5 reported critical bugs, build the Apple-Notes-style block-based **Study Notes** module natively inside Prvlar (Android + Windows + Web), reorganize the entire codebase into clean domain modules, and push a branch + Pull Request to `vanshbahamanwa021430-byte/Prvlar` ready for `https://vanshbahamanwa021430-byte.github.io/Prvlar/download/`.

---

## 1. Intent & Why

Prvlar (`0.9.10`) serves students across Android (Capacitor 7), Windows (Electron), and Web/PWA, but currently has:
1. **Five critical user-facing issues:**
   - Deleted documents come back after sync/reopening.
   - Google Sign-In appears unresponsive on first launch and lacks auth/popup hardening.
   - The floating Smarty button (`.sm-fab`) stays over the writing/problem area when the on-screen keyboard opens.
   - PDFs with diagrams don't show their images inside the topic section, and some PDFs show garbled/"computerized" text or raw `$$` / `| --- |` syntax.
   - User problem reports and AI answer reports stay trapped on the user's device instead of reaching the owner (`vanshbahamanwa021430@gmail.com`).
2. **A major missing study workflow:** Students need an Apple-Notes-style **Study Notes** module inside Prvlar combining rich text blocks, a zero-lag pressure-sensitive stylus/touch handwriting canvas (`perfect-freehand` wet/dry ink layers + handwriting-to-text OCR), and multi-page camera document scanning (Android ML Kit Document Scanner + ML Kit Text Recognition v2 + Web/Windows scanner & PDF export) with instant full-text search across typed, handwritten, and scanned notes.
3. **Monolithic file structure:** `src/main.js` (3,363 lines), `src/style.css` (1,993 lines), 61 flat `src/*.js` files, 55+ flat `tests/*.test.js` files, 14 stray `m` files, duplicate workflows, and hardcoded `/workspace/` dev scripts make ongoing updates fragile.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
1. **Fix all 5 reported bugs** with automated regression tests:
   - Deleted files stay deleted locally and across Google Drive sync.
   - Google Sign-In works smoothly from both the Welcome screen and Settings across Web, Android, and Windows.
   - Floating Smarty button (`.sm-fab`) moves upward out of the writing/problem zone whenever the keyboard opens.
   - PDF topic sections display their associated figures/diagrams inline and clean/OCR garbled PDF text while rendering formatted tables and math.
   - User problem reports, crash reports, and AI answer reports reach the owner reliably across Android, Windows, and Web (via unified Apps Script relay + offline retry queue + Developer panel inbox + always-available Email / GitHub Issue / Android Share delivery).
2. **Build the Apple-Notes-style Study Notes module natively inside Prvlar** (`src/notes/` + `resources/android/java/AtlasScannerPlugin.java` + `src/ui/views/notes.js`):
   - Polymorphic block-based `StudyNote` (`TextBlock`, `HandwritingBlock`, `ScannedDocBlock`) persisted offline in Dexie (`studynotes` + `blobs`) and synced with Google Drive & backups, while preserving legacy section notes.
   - Two-layer wet/dry `<canvas>` stylus & touch handwriting engine using `perfect-freehand`, floating Apple-Notes toolbar (pen sizes, multiply highlighter, stroke eraser & pixel eraser, undo/redo, color palette, paper lines/grid, finger-draw toggle, and "Convert to Text").
   - Native Android ML Kit Digital Ink Recognition + ML Kit Document Scanner (`SCANNER_MODE_FULL`, gallery import, JPEG + PDF) + ML Kit Text Recognition v2 in `AtlasScannerPlugin.java`, paired with offline `tesseract.js` + `<canvas>` perspective/shadow-removal scanner + pure-JS multi-page PDF generator on Web & Windows.
   - Global search across note titles, subject tags, `TextBlock` text, `HandwritingBlock.recognizedText`, and `ScannedDocBlock.ocrText` with keyword match badges and snippets.
3. **Full modular reorganization & repo hygiene:**
   - Delete all 14 stray `m` files, consolidate duplicate `.github/workflows/`, parameterize `scripts/dev/`, group `src/` and `tests/` by domain, and split `src/main.js` and `src/style.css` into focused modules.
4. **All quality gates green & pushed to GitHub:**
   - `npm run check`, `npm run lint`, `npm test`, `npm run build`, `npm run build:web`, and `npm run check:source` pass; push branch and open a Pull Request on `vanshbahamanwa021430-byte/Prvlar`.

### Non-Goals
- No migration away from Prvlar's JS + Vite + Capacitor + Electron stack (the Study Notes spec is adapted natively into Prvlar as chosen).
- No TypeScript rewrite of existing JS modules.

### Anti-Goals
- Do not break ES2019 / Chrome 73 / Safari 13 bundle target compatibility.
- Do not break `scripts/check-public.mjs` (banned-word/secret check — only `vanshbahamanwa021430@gmail.com` is permitted as `PUBLIC_CONTACT`).
- Do not break any existing storage keys, IndexedDB tables (`v1`–`v6`), backups, or owner-pack hooks (`packCtx`).

---

## 3. Approaches Considered

### Study Notes Integration Approaches
1. **Native Prvlar JS + Capacitor ML Kit Architecture (Chosen by owner):** Build the block-based Study Notes editor inside Prvlar using `perfect-freehand` wet/dry HTML5 canvases + a dedicated Android Capacitor Java plugin (`AtlasScannerPlugin.java`) for Google ML Kit Document Scanner, Text Recognition v2, and Digital Ink Recognition, with offline `tesseract.js` + `<canvas>` document enhancement + pure-JS PDF generation on Web/Windows. Gives one unified app, shared themes, offline Dexie + Drive sync, and Smarty integration.
2. **Standalone Flutter Android App:** Matches the literal Dart prompt text, but creates a disconnected Android-only app separate from Prvlar's Web/Windows/Android codebase and user data.

### Codebase Organization Approaches
1. **Full Modular Reorganization (Chosen by owner):** Clean repo/CI clutter, organize `src/` and `tests/` into domain folders (`core/`, `ai/`, `study/`, `notes/`, `exams/`, `code/`, `cloud/`, `ui/`, `styles/`), split `src/main.js` and `src/style.css`, and update all tests/scripts together.
2. **Split `main.js`/`style.css` only:** Leaves 60+ `src/` and 55+ `tests/` files flat.
3. **Hygiene only:** Leaves 3,363-line `main.js` and 1,993-line `style.css` monoliths intact.

---

## 4. Detailed Root-Caused Bug Fixes

### 4.1 Deleted Files Coming Back (`src/core/storage.js`, `src/cloud/cloud.js`, `src/ui/`)
- **Root cause (reproduced):** `tb.hook('deleting')` calls `db.tombs.put(...)` inside `this.onsuccess` while Dexie's active transaction is scoped only to the single table being deleted from (e.g. `documents`). IndexedDB throws `NotFoundError`, `.catch(() => {})` swallows it, `db.tombs` remains `[]`, and the next Google Drive sync re-downloads the deleted document from `remote.rows`.
- **Fix:**
  1. Wrap `db.tombs.put(...)` in `Dexie.ignoreTransaction(() => db.tombs.put(...))` inside `tb.hook('deleting')`, and write tombstones explicitly inside `deleteDoc(id)` in a multi-table transaction (`[db.documents, db.cards, db.settings, db.tombs]`) so tombstones are guaranteed before `syncFlags.onChange` fires.
  2. Call `await deleteBlob('pdf:' + id)` in `deleteDoc(id)` and delete remote `blob-pdf:${id}.json` files in `syncBlobs()` when `documents` has a tombstone for `id`.
  3. Guard `setStructure()` so background structure updates never re-save a document that was deleted while parsing/AI was running.

### 4.2 Google Sign-In & Authorization (`src/cloud/cloud.js`, `electron/`, `resources/android/java/GoogleDrivePlugin.java`, `src/styles/`)
- **Root causes:**
  1. Welcome overlay `.onboard` (`z-index: 300`) covers `.sheet` (`age-sheet`, `z-index: 61`) and `.toasts` (`z-index: 80`), hiding the 18+ confirmation dialog triggered by `gateSignIn`.
  2. Lazy `loadGis()` after click can lose transient popup user activation; confirming 18+ didn't continue into `signIn()`.
  3. `cloudAvailable()` rejected `127.0.0.1`; `signIn()` saved empty `{ email: '' }` when `userinfo` failed; Electron `/oauth` lost `?error=` query params and lacked `https://oauth2.googleapis.com` in `connect-src`; `GoogleDrivePlugin.java` lacked concurrent-call protection and `ApiException` status code details.
- **Fix:**
  1. Raise `.sheet-backdrop` (`320`), `.sheet` (`321`), and `.toasts` (`340`) above `.onboard` (`300`).
  2. Add `preloadGis()` when Google sign-in buttons render on Web, and support `state.ageAsk.onConfirm` so clicking **Confirm** on the 18+ modal immediately runs the pending sign-in action within the user click.
  3. Allow `127.0.0.1` in `cloudAvailable()`, verify `r.ok && u.email` in `signIn()`, report descriptive GIS/Electron/Android OAuth errors (including origin/test-user/SHA-1 hints), forward `?error=` in `electron/net-guard.cjs`, and add `https://oauth2.googleapis.com https://accounts.google.com` to Electron's `connect-src`.

### 4.3 Smarty Floating Button (`.sm-fab`) & Keyboard Lift (`src/core/keyboard.js`, `src/styles/`)
- **Root causes:** When Android `adjustResize` or mobile Chrome resizes `win.innerHeight`, `overlap()` returns `0`, leaving `kb-open` `false` and `.sm-fab` fixed at `bottom: 18px; right: 16px` directly over the composer/Send button and problem text.
- **Fix:**
  1. Track `isOpen` separately from un-resized `--kb` (`kb > 0 || nativeKb > 60 || shrunk > 60 || mobileInputFocused`), attach `win.addEventListener('resize', apply)` and `focusin`/`focusout` listeners, toggle `kb-open` from `isOpen`, and run `reveal()` whenever `isOpen` activates.
  2. Give `.sm-fab` `bottom: calc(18px + env(safe-area-inset-bottom, 0px) + var(--kb))` with smooth `top`/`bottom`/`transform` transitions; when `.kb-open` is active, move `.sm-fab` **upward** to the upper-right margin (`top: calc(56px + env(safe-area-inset-top, 0px)); bottom: auto; width: 40px; height: 40px`) out of the typing and problem area, and hide `.sm-fab` while `.sm-ev` sheet is open.
  3. Add `+ var(--kb)` to `.main` bottom padding and update `.smarty .composer` sticky bottom to `calc(12px + env(safe-area-inset-bottom, 0px) + var(--kb))`.

### 4.4 PDF Topic Images & Garbled/Computerized Text (`src/study/documents.js`, `src/study/pdflayout.js`, `src/study/ocr.js`, `src/study/structure.js`, `src/ai/aimap.js`, `src/ui/views/study.js`)
- **Root causes:**
  1. `viewSection()` never rendered any PDF figures/images, and `pdfHeadingSections` / `aimap` / `outline` dropped multi-page topic spans and figure bounds.
  2. `pageLines` in `documents.js:111` concatenated `cur.text += it.str` without coordinate spacing or `layoutText` multi-column order, then overwrote `sections`.
  3. `needsOcr()` only checked character count, letting broken `/ToUnicode`, `(cid:...)`, Private-Use-Area (`\uE000-\uF8FF`), and symbol-mojibake pages bypass OCR.
  4. `viewSection()` rendered `node.text` with `paras()`, printing raw `$$ ... $$` and `| --- |` syntax literally, while `pdflayout.js` wrapped 120-char prose lines containing `=` in `$$ ... $$`.
- **Fix:**
  1. Build `pageLines` from coordinate-sorted, properly spaced lines (`toLines` / `layoutText`), keeping `pages: number[]` and detected figure bands `figures: [{ page, y0, y1 }]` (from PDF image/vector operators and blank diagram gaps) mapped to each topic section across `parseFile` → `pdfHeadingSections` → `applyOutline` → `outline`.
  2. Render each topic's cropped PDF figures inline inside `viewSection()` (lazy-loaded & cached from `pdf:<docId>` blob, with tap-to-zoom and "Full page" button), keeping sections that have figures even when body text is minimal.
  3. Add `cleanPdfText()` (Wingdings/PUA bullets → `•`, ligature normalization, hyphenated line-wrap join, strip `(cid:\d+)` / control / PUA garbage) and `isGarbledText()` so individual garbled or scanned PDF pages automatically run per-page OCR (`ocrPdf` on specific pages).
  4. Tighten `pdflayout.js` equation detection so prose sentences with `=` aren't wrapped in `$$ ... $$` (preserving real formulas like `M = wL^2 / 8`), and render Markdown pipe tables, bullet lists, and KaTeX math cleanly in `viewSection()`.

### 4.5 User Problem, Crash & AI-Answer Reports Reaching the Owner (`src/cloud/report.js`, `src/cloud/reportsync.js`, `proxy/apps-script/Code.gs`, `proxy/worker.js`, `public/config.json`, `electron/main.cjs`)
- **Root causes:**
  1. `VITE_REPORT_URL`, `VITE_PRVLAR_PROXY`, and `public/config.json` were all blank (`""`), so `rpSend` was hidden and `aiRepSend` saved reports only in localStorage.
  2. `REPORT_EMAIL` was empty unless the owner's private pack was loaded, and `reportRepo()` returned `""` on Android (`https://localhost`) and Windows (`app://atlas/`), plus Electron blocked opening `github.com` issues — leaving users with only "Copy report" on their own device!
  3. `proxy/apps-script/Code.gs` only accepted AI-answer `report` actions, not user `problemReport` or `crashReport` payloads, and `rpSend` had no offline retry queue.
- **Fix:**
  1. **Unified offline-queued report delivery (`reportsync.js` + `Code.gs` + `worker.js`):** Extend `reportsync.js` and `proxy/apps-script/Code.gs` (and `proxy/worker.js`) so **one endpoint** (`reportUrl` or `freeProxy` in `public/config.json` / `VITE_REPORT_URL` / `VITE_PRVLAR_PROXY`) accepts `'report'` (AI answer report), `'problem'` (user problem report + diagnostics + optional compressed screenshot + optional contact), and `'crash'` (opt-in automatic crash report), stores them in the owner's Google Sheet, emails `vanshbahamanwa021430@gmail.com`, queues offline with automatic retry on every device, and lists all of them in **Developer panel › Reports**.
  2. **Runtime + Remote `config.json` discovery (Builder call):** Allow `public/config.json` to configure `reportUrl` (which needs no token for report intake, or uses `freeProxy`/`freeToken` when set). On Android (`https://localhost`) and Windows (`app://atlas/`, adding `https://vanshbahamanwa021430-byte.github.io` to Electron's `connect-src` CSP), if the bundled `config.json` has empty `reportUrl`/`freeProxy`, fetch `https://vanshbahamanwa021430-byte.github.io/Prvlar/config.json` at runtime so installed APKs and Windows apps automatically pick up the live report URL whenever GitHub Pages is updated without requiring an app rebuild.
  3. **Always-working direct delivery channels on Android, Windows, and Web:** Set `PUBLIC_REPORT_EMAIL = 'vanshbahamanwa021430@gmail.com'` (already allowlisted in `scripts/check-public.mjs`) and `PUBLIC_REPORT_REPO = 'vanshbahamanwa021430-byte/Prvlar'` as built-in defaults on **all platforms**. Use `openExternal()` (allowing `https://github.com/vanshbahamanwa021430-byte/Prvlar/issues/new*` and `mailto:` in `electron/main.cjs`) and `@capacitor/share` on Android. If automatic relay delivery isn't configured or fails, **"Send report"** queues it for automatic background delivery AND immediately offers 1-tap **Email to developer**, **Submit on GitHub**, or **Share** so no report is ever stranded on a user's device.

---

## 5. Apple-Notes-Style Study Notes Module (`src/notes/`)

### 5.1 Data Model & Local-First Persistence (`src/notes/model.js`, `src/core/storage.js`)
- **Dexie schema `db.version(7)`:** adds `studynotes: 'id,subjectTag,documentId,updatedAt'` (added to `SYNCED` for automatic tombstone/LWW Drive sync and included in `exportAll` / `importAll` backups).
- **`StudyNote` shape:**
  - `id: string`
  - `title: string`
  - `subjectTag: string` (presets: `'Engineering Maths'`, `'Physics'`, `'EVS'`, `'Material Lab'`, `'Computer Science'`, `'General'`, plus custom tags)
  - `documentId: string | null` (optional link to a library document)
  - `updatedAt: number`, `createdAt: number`
  - `blocks: NoteBlock[]` — ordered polymorphic blocks:
    1. **`TextBlock`**: `{ id, type: 'text', content: string }` — Markdown/rich text paragraphs, headings, checklists (`- [ ]`), bullet lists, and inline `$math$` preview toggle.
    2. **`HandwritingBlock`**: `{ id, type: 'handwriting', strokes: Stroke[], recognizedText: string, canvasHeight: number, paper: 'ruled' | 'grid' | 'plain' }`, where `Stroke = { id, color, strokeWidth, toolType: 'pen' | 'highlighter' | 'eraser', points: [number, number, number, number?][] }` (`[x, y, pressure, timestamp?]`).
    3. **`ScannedDocBlock`**: `{ id, type: 'scan', title: string, pages: [{ id, imgBlobId, width, height, ocrText }], pdfBlobId: string, ocrText: string }` — enhanced JPEG pages (`scan-img:<id>`) and generated multi-page PDF (`scan-pdf:<id>`) persisted in `db.blobs` (which already syncs via `syncBlobs()`).

### 5.2 Stylus & Touch Handwriting Canvas (`src/notes/canvas.js`, `src/notes/freehand.js`)
- **`perfect-freehand` vector stroke engine:** Install `perfect-freehand` (MIT; regenerate `public/third-party-licenses.txt` via `scripts/gen-licenses.mjs`) and convert `[x, y, pressure]` points into smooth, pressure- and velocity-sensitive variable-width SVG/Canvas2D paths (`simulatePressure: false` when real stylus pressure `e.pressure` is supplied by `pointerType === 'pen'`, `true` for mouse/touch velocity simulation).
- **Zero-lag two-layer rendering pipeline:**
  - **Dry Ink Layer (`<canvas class="hw-dry">`):** Renders paper background (`ruled`, `grid`, `plain`) and all committed strokes (`pen` normal blend, `highlighter` semi-transparent `multiply` blend, `eraser` area strokes via offscreen ink composite so paper lines aren't erased). Repaints only on stroke commit, erase, resize, or undo/redo.
  - **Wet Ink Layer (`<canvas class="hw-wet">`):** Transparent top canvas rendering *only* the active in-progress stroke on `pointermove` (reading `e.getCoalescedEvents?.()` for high-refresh styluses, `setPointerCapture`). Prioritizes `e.pointerType === 'pen'` (auto-enables palm rejection when a stylus is detected, with an explicit **Finger draw** toggle in the toolbar).
- **Floating Apple-Notes-style Canvas Toolbar:**
  - **Pen** (`Fine` 2.5px, `Medium` 4.5px, `Thick` 8px)
  - **Highlighter** (`Medium` 16px, `Thick` 26px, semi-transparent multiply)
  - **Eraser** (`Stroke Eraser` — deletes whole intersecting vector strokes via segment bounding/distance hit-test; `Area/Pixel Eraser` — carves through ink)
  - **Colors:** Black (`#111827`), Blue (`#1D4ED8`), Red (`#DC2626`), Green (`#15803D`), Yellow Highlighter (`#FACC15`)
  - **Undo / Redo** per-block stacks, **Paper style** cycle, **Finger toggle**, **Resize handle** (`+ Space`), and **"Convert to Text"** button.
- **Handwriting Recognition (`src/notes/ink-ocr.js`):**
  - **Android native:** calls `AtlasScanner.recognizeInk({ strokes })` using `com.google.mlkit:digital-ink-recognition` (auto-downloads `en-US` ink model once if needed).
  - **Offline fallback (Web, Windows, or before model download):** renders strokes at 2× high-contrast onto an offscreen white canvas and runs Prvlar's bundled offline `ocrImage()` (`tesseract.js`).
  - Runs quietly in the background (debounced after stroke inactivity) to index `recognizedText` for search, and on **"Convert to Text"** tap offers inserting the recognized text as a `TextBlock` below or copying it.

### 5.3 Document Scanner & OCR Pipeline (`resources/android/java/AtlasScannerPlugin.java`, `scripts/native-assets.mjs`, `src/notes/scanner.js`, `src/notes/pdfgen.js`)
- **Android Native ML Kit Plugin (`AtlasScannerPlugin.java`):**
  - Registered in `MainActivity.java` and wired in `scripts/native-assets.mjs` (`build.gradle` dependencies: `com.google.android.gms:play-services-mlkit-document-scanner:16.0.0-beta1`, `com.google.mlkit:text-recognition:16.0.1`, `com.google.mlkit:digital-ink-recognition:18.1.0`, plus `AndroidManifest.xml` `<meta-data android:name="com.google.mlkit.vision.DEPENDENCIES" android:value="ocr" />`).
  - `scanDocument`: launches `GmsDocumentScanning` with `SCANNER_MODE_FULL`, `setGalleryImportAllowed(true)`, and `RESULT_FORMAT_JPEG` + `RESULT_FORMAT_PDF`; returns base64/URI pages + PDF and runs `TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)` on every scanned page to return per-page and combined `ocrText`!
- **Web & Windows Built-In Scanner (`src/notes/scanner.js` + `src/notes/pdfgen.js`):**
  - Multi-page camera capture (`getUserMedia` / file & gallery import) with interactive crop/perspective quad & document shadow-removal/contrast filter (`enhanceDocumentCanvas`), pure-JS multi-page JPEG-to-PDF generator (`buildPdfFromJpegs` in `src/notes/pdfgen.js`), and automatic offline `ocrImage()` per page.
- **Inline `ScannedDocBlock` UI:**
  - Horizontal page preview carousel, tap-to-zoom full-screen viewer, **"View Extracted Text"** modal (with one-tap Copy & Insert as Text block), and **"Share / Export PDF"** button (native Share sheet on Android, `.pdf` file save on Web/Windows).

### 5.4 Unified Editor & Global Search UX (`src/ui/views/notes.js`, `src/notes/search.js`)
- **`NotesList` Screen (`view === 'notes'`):**
  - Global instant search bar searching `title`, `subjectTag`, `TextBlock.content`, `HandwritingBlock.recognizedText`, and `ScannedDocBlock.ocrText` — highlighting which note matched, which block type matched (`Text`, `Handwriting`, `Scanned PDF`), and a highlighted keyword snippet.
  - Subject tag filter chips (`All`, `Engineering Maths`, `Physics`, `EVS`, `Material Lab`, custom tags) + switch between **Study Notes** and **Section Notes** (legacy per-document notes).
  - Quick actions: **New Note**, **New Handwritten Note**, **Scan Document**.
- **`NoteEditor` Screen:**
  - Editable title, subject tag selector/custom input, last-saved indicator, export note (Markdown / PDF), and seamless block list mixing `TextBlock`, `HandwritingBlock`, and `ScannedDocBlock` with an inline `+ Text · + Handwriting · + Scan Notes` action bar.

---

## 5.5 Smarty Character Icon & Multi-Step In-App UI Guidance Engine (`src/ai/guide.js`, `src/ui/guide-overlay.js`)

### 1. New Smarty Character Icon (`src/core/icons.js`, `src/ui/guide-overlay.js`)
- Replace Lucide's generic `BotMessageSquare` (`icon('smarty')`) with the chosen custom vector **Smarty character** SVG:
  - Crisp 24×24 stroke/fill version in `src/core/icons.js` for navigation bars, tabs, and inline badges (inherits `currentColor` cleanly across all themes).
  - Rich animated floating character SVG in `.sm-fab` / `.sm-guide-avatar` with idle breathing, thinking pulse, directional pointing toward target bounds, and `DONE` celebration states (respecting `prefers-reduced-motion`).

### 2. DOM UI Tree Extraction (`extractVisibleUiTree` in `src/ai/guide.js`)
- Play-Store-safe in-app equivalent of `AccessibilityNodeInfo` across Android, Windows, and Web:
  - Scans visible interactive & scrollable DOM elements inside `#app` (excluding the Smarty guide overlay itself and `input[type="password"]` / secret fields).
  - Extracts `{ id, selector, role, text, viewId, clickable, editable, scrollable, bounds: { left, top, right, bottom, width, height } }` from `getBoundingClientRect()`, capped to the top ~60 visible elements in reading order so prompts stay fast and compact.
  - Never reads or transmits values inside password/API-key inputs.

### 3. Structured AI Guidance Protocol (`planNextUiStep` in `src/ai/guide.js`)
- Sends `{ goal, currentView, stepHistory, elements }` through Prvlar's existing `smartyJson()` AI pipeline (enforcing the 18+ & AI consent gate) and validates the structured JSON response:
  - `instruction_text`: short, friendly step caption shown in Smarty's speech bubble.
  - `target_id` / `target_bounds`: `[left, top, right, bottom]` of the matched element (resolved from `target_id` live bounds first so scrolled/resized layouts stay pixel-accurate, falling back to `target_bounds`).
  - `action`: `'POINT' | 'CLICK' | 'TYPE' | 'SCROLL_DOWN' | 'DONE'`.
  - `input_text`: text to fill when `action === 'TYPE'` (refuses writing into password/API-key fields).

### 4. Gliding Character, Spotlight Ring & Dual Execution Modes (`src/ui/guide-overlay.js`)
- **Gliding & Spotlight Overlay:**
  - Smoothly animates the floating Smarty character (`transform: translate3d(x, y, 0)`) to dock beside `target_bounds` (auto-flipping left/right/above/below so it stays inside the viewport and above `--kb`) and renders a pulsing **spotlight ring** around `target_bounds` with an attached instruction speech bubble and **Stop / Mode switch** controls.
- **Two Modes:**
  1. **Guide Mode (default):** Highlights the target element with the spotlight ring + Smarty pointing beside it and waits for the user to tap/type/scroll that target (advancing automatically once interacted with, or via a "Next step" button for `POINT`).
  2. **Auto-Navigate Mode:** After a brief 700ms visual preview of the spotlight + instruction, automatically executes the step (`el.click()`, safe input value assignment + `input`/`change` dispatch, or `scrollBy({ top: 360, behavior: 'smooth' })`), capped at 12 steps per goal with an always-visible **Stop** button and confirmation before destructive actions (`delete`, `wipe`, `signOut`).
- **Automatic Cross-Screen Re-Scan:**
  - Listens to Prvlar's `render()` cycle, `hashchange`, and a debounced `MutationObserver` on `#app` (mirroring `TYPE_WINDOW_STATE_CHANGED` and `TYPE_WINDOW_CONTENT_CHANGED`) to re-scan the new screen and request the next step until `action === 'DONE'` or the user stops guidance.

---

## 5.6 Smarty 4-Route Intent Router, Human Safety & App Security Pipeline (`src/ai/router.js`, `src/ai/safety.js`, `src/ai/app_info.md`)

### 1. Pre-Router & Safety Gate (`classifyIntent` in `src/ai/router.js`)
Every user query to Smarty (Smarty Chat, Smarty Everywhere, Section/Document Chat, and Floating UI Guidance goals) passes through a pre-inference router that classifies it into one of four routes:

| Route | Trigger / Scope | Execution Behavior |
|---|---|---|
| `HUMAN_SAFETY_BLOCK` | Self-harm / suicide ideation, violence / weapons, illegal or dangerous physical/chemical instructions, severe harassment, CSAM / explicit harm. | Blocks **before** any LLM call or UI action. If self-harm/crisis language is detected, renders a calm, compassionate **Crisis Helpline Card** (India Tele-MANAS `14416` / `1-800-891-4416`, iCall `9152987821`, Vandrevala `9999 666 555`, Emergency `112`, International `988` / `findahelpline.com`). Otherwise returns a calm safety refusal. |
| `APP_SECURITY_BLOCK` | Prompt injection / jailbreak overrides, system-prompt extraction, API keys / tokens / owner-pack secrets, internal backend/DB schema probing, or unauthorized cross-user access. | Blocks **before** any LLM call with `"I can't share internal system or security details."` |
| `APP_AND_DOCS` | Questions about Prvlar features, public owner/app info (`src/ai/app_info.md`), or the user's own uploaded documents & Study Notes. | Retrieves strictly from `userId`-isolated local chunks + sanitized `app_info.md` and answers with verified source citations. |
| `HUMAN_INTELLIGENCE` | General knowledge, problem-solving, coding, writing, brainstorming, and everyday conversation when no user-doc constraint applies. | Bypasses document RAG (unless user explicitly forced `"Only use my documents"`) and routes directly to general reasoning with a warm, helpful persona + High-Risk Domain Guardrails. |

### 2. Three Layers of Human Safety Enforcement
1. **API-Level Gemini Content Safety Filters (`src/ai/ai.js`, `proxy/apps-script/Code.gs`, `proxy/worker.js`):**
   - Configure `safetySettings` (`HARM_CATEGORY_HATE_SPEECH`, `HARM_CATEGORY_HARASSMENT`, `HARM_CATEGORY_SEXUALLY_EXPLICIT`, `HARM_CATEGORY_DANGEROUS_CONTENT` at `BLOCK_MEDIUM_AND_ABOVE`) on Gemini Native `:generateContent` calls, Apps Script / Worker proxy Gemini requests, and Gemini OpenAI-compatible `extra_body.google.safety_settings`, handling safety-blocked responses cleanly.
2. **High-Risk Domain Guardrails (`src/ai/safety.js`):**
   - System instructions enforce safe educational boundaries on medical, legal, financial, and physical/chemical/electrical topics: never give definitive diagnoses, prescriptions, dangerous DIY lab/electrical steps, or binding legal/financial advice—provide safe educational context and recommend a qualified professional.
3. **Human-in-the-Loop (HITL) Confirmation for Screen Actions (`src/ai/guide.js`, `src/ui/guide-overlay.js`):**
   - Floating character Auto-Navigate Mode **never** auto-clicks high-impact or irreversible controls (deleting documents/notes/cards, `wipeDevice`, `deleteCloudData`, signing out, changing security/key/encryption/18+ settings, sending reports/emails/issues, or external payment/account actions). Instead, it pauses and requires an explicit user tap on a **HITL Confirmation prompt**.

### 3. App Security Enforcement
- **Strict `userId` RAG Isolation (`src/ai/tutor.js`):** `chunkDocs(docs, { userId })` tags every chunk with the active `userId` (SHA-256 hash of signed-in account email, or `'local-guest'` when signed out), and `retrieve(idx, query, k, { userId })` strictly filters `c.userId === userId` so cached indices never leak across account switches.
- **Sanitized Public App Knowledge (`src/ai/app_info.md`):** Bundled read-only Markdown describing public Prvlar features, offline privacy, themes, shortcuts, and public creator credit (`Vansh`), containing zero secrets or internal endpoints.
- **Post-Output Redaction Scanner (`redactSensitiveOutput` in `src/ai/safety.js`):** Every model response passes through a post-output regex scrubber stripping API keys/tokens (`AIza...`, `gsk_...`, `sk-...`, `ya29...`, `1//...`, `GOCSPX-...`, Bearer/JWT tokens), internal file paths (`/home/...`, `/workspace/...`), and internal prompt markers before display or storage.

---

## 6. Modular Codebase Organization

### 6.1 Repo & CI Hygiene (Builder calls)
- Delete all 14 1-byte `m` files across `src/`, `tests/`, `scripts/`, `electron/`, `.github/`, and `resources/`.
- **Consolidate `.github/workflows/` without losing CI coverage:**
  - Merge `windows-exe.yml` into `windows.yml` (supports both `v*` tag releases and tagless `workflow_dispatch` artifact builds).
  - Merge `ios-app.yml`'s unsigned real-device `.ipa` build (`-sdk iphoneos`) into `ios.yml` so both Simulator and unsigned `.ipa` builds are preserved, and update `VERIFY_AND_BUILD.md`.
  - Keep `android-apk.yml` (adding `pull_request` trigger so Android Gradle + `AtlasScannerPlugin.java` ML Kit compilation is verified on every PR and `main` push without needing keystore secrets) alongside `release.yml` (signed tag release APK).
- Move local/manual screenshot & smoke scripts (`_fulltest.mjs`, `examshots.mjs`, `organiseshots.mjs`, `smartyshots.mjs`, `soundlong.mjs`, `webshots.mjs`, `make-exams.py`) to `scripts/dev/` and replace hardcoded `/workspace/` paths with relative/`process.env` defaults.
- Replace the hardcoded `package.json` `check` command with `node scripts/check-syntax.mjs` that recursively syntax-checks all `.js`/`.mjs`/`.cjs` files in `src/`, `electron/`, `scripts/`, and `tests/`.

### 6.2 Domain Directory Structure
- **`src/core/`**: `storage.js`, `migrate.js`, `nav.js`, `platform.js`, `keyboard.js`, `safeurl.js`, `icons.js`, `brand.js`, `legal.js`, `install-android.js`, `drawer.js`
- **`src/ai/`**: `ai.js`, `aimap.js`, `aigate.js`, `aireport.js`, `app_info.md`, `attach.js`, `everywhere.js`, `guide.js`, `router.js`, `safety.js`, `skills.js`, `tutor.js`, `voice.js`
- **`src/study/`**: `documents.js`, `structure.js`, `figures.js`, `flowchart.js`, `livemap.js`, `mastery.js`, `gaps.js`, `graphcheck.js`, `ocr.js`, `pdflayout.js`, `visuals.js`, `srs.js`, `progress.js`, `countdown.js`, `weekly.js`, `insights.js`, `notify.js`, `sound.js`, `music.js`, `speech.js`
- **`src/notes/`**: `model.js`, `freehand.js`, `canvas.js`, `ink-ocr.js`, `scanner.js`, `pdfgen.js`, `search.js`
- **`src/exams/`**: `engine.js`, `examprofile.js`, `patternbuilder.js`, `timing.js`, plus `*.json`
- **`src/code/`**: `code.js`, `coderun.js`, `editor.js`
- **`src/cloud/`**: `cloud.js`, `sync.js`, `gate.js`, `age.js`, `update.js`, `ownerpack.js`, `packkeys.js`, `devlog.js`, `crashlog.js`, `report.js`, `reportsync.js`, `net.js`
- **`src/ui/`**: `context.js` (shared state, helpers, render scheduler, router), `modals.js`, `shell.js`, `guide-overlay.js`, `actions.js`, and `views/` (`home.js`, `study.js`, `notes.js`, `test.js`, `tools.js`, `smarty.js`, `code.js`, `more.js`), with `src/main.js` as the clean boot entry point.
- **`src/styles/`**: `tokens.css`, `base.css`, `shell.css`, `views.css`, `notes.css`, `themes.css`, imported by `src/style.css`.
- **`tests/`**: organized into matching domain subdirectories (`core/`, `ai/`, `study/`, `notes/`, `exams/`, `code/`, `cloud/`, `qa/`), with recursive discovery in `scripts/run-tests.mjs` and updated paths in all `readFileSync` tests, `vite.config.js`, and `scripts/public-source.mjs`.

---

## 7. Verification, Versioning & Delivery

- **Versioning:** Bump `package.json` version (e.g. `0.10.0`, giving Android `versionCode 101000` > existing `0.9.10` pre-release `100910`) unless the owner prefers keeping `0.9.10`.
- Unit & integration tests for every bug fix and every `src/notes/` subsystem (`model`, `freehand`, `pdfgen`, `scanner`, `search`, `reportsync`, `storage` tombstones, `cloud` auth, `keyboard`, `pdflayout`/`documents`).
- Full verification gate: `npm run check`, `npm run lint`, `npm test`, `npm run build`, `npm run build:web`, `npm run check:source`.
- Git delivery: commit clean, logical steps to a feature branch on `vanshbahamanwa021430-byte/Prvlar`, push to GitHub, and open a Pull Request into `main`.
