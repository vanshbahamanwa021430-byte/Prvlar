---
trigger: always_on
description: Always-on architectural, offline-first, privacy, security, and v0.9.10 regression invariants for Prvlar (v0.9.10 -> v1.0).
---

# Prvlar — Workspace Engineering Invariants (`AGENTS.md`)

## 1. Stack & Build Reality
- **Runtime & Frameworks:** Vanilla HTML/CSS/ES-Module JS, Vite `6`, Dexie `4`, Electron `42`, Capacitor `7` (`android/` is generated via `npm run android:sync` and is **NOT** committed; `ios/` is a source scaffold only — not yet shipped).
- **Build Outputs:**
  - `dist/` — produced by `npm run build` (`vite build && node scripts/check-public.mjs dist`), consumed by Capacitor (`android`) and Electron local dev (`npm run desktop`).
  - `dist-web/` — produced by `npm run build:web` (`vite build --outDir dist-web && node scripts/check-public.mjs dist-web`), consumed by static web hosts (GitHub Pages, Firebase, Netlify, Vercel) and `npm run package:win` (`electron-builder.public.json`).
- **Script Discipline:** Always inspect `package.json` `"scripts"` before invoking build, lint, syntax-check, or test commands.
- **Engine Compatibility:** Keep production JS bundle compatible with `vite.config.js` targets (`es2019`, `chrome73`, `safari13`, `firefox68`, `edge79`) unless explicitly upgraded in a Capacitor 8 milestone.

## 2. Local-First & Zero Mandatory Accounts
- Reading documents, notes, Study Map / Living Map, flashcards (SM-2 & FSRS-6), mock exams, blurting, streaks, search, code runner (JS + offline-cached Pyodide), and on-device OCR **MUST work 100% offline with zero network calls and zero mandatory sign-in**.
- Any network failure must degrade gracefully with clear offline copy and never block local study flows.

## 3. Privacy-First & Consent Gates
- **Zero Trackers:** Never add analytics SDKs, ad SDKs, telemetry beacons, fingerprinting, or unconsented third-party network calls.
- **Strict Gating:** Remote AI calls, Google Sign-In / Drive `appDataFolder` sync, automatic crash reports, and remote `"Report AI answer"` uploads must remain strictly gated behind neutral age-bracket eligibility and explicit, unbundled user consent checks.

## 4. Hard Freeze on `appId` & Signing Continuity
- **HARD FREEZE:** NEVER rename `"appId": "com.knowledgeatlas.app"` in `capacitor.config.json` or `applicationId "com.knowledgeatlas.app"` in `scripts/native-assets.mjs` without explicit written owner sign-off. Renaming breaks Android in-place APK upgrades over `v0.9.9`/`v0.9.10` and strands/isolates user `IndexedDB` study data.
- Release APKs must continue to verify against the canonical release keystore (`SHA-1` prefix `0E:AD:62:9A:...:E2:DB`).

## 5. Dependency & Capacitor Plugin Hygiene
- **Never** run `npm install <pkg>@latest` for Capacitor or `@capacitor-community/*` plugins.
- Always run `npm view <pkg> versions peerDependencies engines --json` first and match plugin major versions strictly to the active `@capacitor/core` major (`7.x` on Cap 7; e.g., `@capacitor-community/text-to-speech@^6.1.0` requires `@capacitor/core >= 7.0.0`, while `8.0.2` requires `>= 8.0.0`).

## 6. Security & Secret Handling
- **DOM Sanitization:** Sanitize **ALL** AI outputs, OCR text rendered as HTML, Markdown, Mermaid SVG, KaTeX HTML, CSV imports, and `.apkg` card HTML via `dompurify` before DOM insertion (`innerHTML`, `insertAdjacentHTML`).
- **Zero Hardcoded Secrets:** Never hardcode API keys (`AIza...`, `gsk_...`, `sk-...`), OAuth client secrets (`GOCSPX-...`), refresh tokens (`1//...`), or new static secrets in `src/`, `public/`, `scripts/`, or `.env.production`.
- **Redacted Inspection:** Never print, echo, or log secret values from `.env*` or `public/config.json` (inspect key names/presence only).

## 7. Low-RAM Android WebView Performance Hygiene
- Lazy-load heavy modules (PDF.js reader, Mammoth DOCX, JSZip PPTX/XLSX, CodeMirror 6, Tesseract OCR, SQLite WASM / `sql.js`, `fzstd`, search index builder / `minisearch`, Mermaid/KaTeX) dynamically on first use.
- Preserve `v0.9.10`'s 117 KB (13%) startup bundle savings, low-memory lite mode (`navigator.deviceMemory`), and solid-surface fallback for the frosted Glass theme (guarded by `npm run test:visual`).

## 8. Mandatory `v0.9.10` Regression Protections
- **Notifications Proxy:** Never `await` the Capacitor `LocalNotifications` plugin proxy object directly (`LocalNotifications.then()` throws on Android); only `await` concrete plugin methods (`checkPermissions()`, `schedule()`, etc.), and never let a failed permission check block app startup.
- **Undefined Section Labels:** Always guard sections with missing `ref` / `title` / `text` before `.length`, `.slice()`, or `.reduce()`.
- **Keyboard & Viewport:** Preserve `100dvh` layout, `adjustResize`, Capacitor Keyboard native resize, `visualViewport` bottom-bar/sheet lift (`src/keyboard.js`), and `scrollIntoView` on input focus.
- **Grading & Math:** Preserve Indian/Western comma & fraction numerical grading (`"1,000"`, `"1,00,000"`, `"1/2"`), multi-correct letter grading (`"A,B"`), unreadable numeric input = blank (`0`, not negative marks), `0%` percentage floor, safe re-marking validation, and `NaN%` guards across rings/averages/focus/weekly reports.
- **Local Timezone Discipline:** Always use device **local** calendar dates (`YYYY-MM-DD`, never UTC `toISOString().slice(0, 10)`) for backup filenames, daily review caps, `reviewLogs.localDay`, exam countdowns, and streaks.
- **Planner Continuity:** Keep tasks missed before a past exam date visible instead of silently dropping them.
