# Prvlar Security Hardening (`v0.9.10` -> `v1.0` Milestone `0.2`)

This document records the network, desktop shell, DOM/XSS, secret-scanning, and proxy-token security boundaries enforced in Prvlar builds.

---

## 1. Production Cleartext Lockdown (Android, iOS Scaffold & Web)

- **Capacitor Production Config (`capacitor.config.json`):**
  - `"appId"` remains permanently frozen at `"com.knowledgeatlas.app"` to preserve Android APK signing continuity and `IndexedDB` origin storage across upgrades.
  - `"server.androidScheme"` is locked to `"https"` and `"cleartext"` is **omitted** (never `true`).
  - Local development live-reload lives in a separate `capacitor.config.dev.json` file that is never used by production or CI builds.
- **Android Network Security Config (`resources/network_security_config.xml` & `scripts/native-assets.mjs`):**
  - Release builds enforce `<base-config cleartextTrafficPermitted="false">` trusting only system root certificates.
  - `scripts/native-assets.mjs` throws at build time if `cleartextTrafficPermitted="true"` is present or `cleartextTrafficPermitted="false"` is missing, and sets iOS `NSAllowsArbitraryLoads` to `<false/>`.
- **Build-Time Enforcement (`scripts/check-public.mjs`):**
  - Every `npm run build` (`dist/`) and `npm run build:web` (`dist-web/`) executes `scripts/check-public.mjs`, which fails the build if production `capacitor.config.json` sets `cleartext: true` or if `resources/network_security_config.xml` allows cleartext.
- **User-Facing Guidance in AI Settings (`plainHttpWarning` in `src/ai.js` & `src/main.js`):**
  - Entering a plain `http://` LAN router URL (such as `http://192.168.1.20:20128/v1` for OmniRoute) displays an explicit warning banner explaining that production builds block cleartext HTTP traffic and recommending an `https://` endpoint (or `http://127.0.0.1` loopback on the same Windows PC).

---

## 2. Electron Desktop Shell Hardening (`electron/main.cjs` & `electron/net-guard.cjs`)

- **Renderer Isolation:** `BrowserWindow` enforces `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and `webSecurity: true` (including on the sandboxed Spotify login child window). All Chromium permission requests are denied by default.
- **Privileged `app://` Protocol Guard:** Normalizes paths under `dist/` and rejects `../` path traversal with HTTP `403`.
- **Strict Content-Security-Policy (`MAIN_CSP`):**
  - Broad `'unsafe-eval'` has been **removed** from the main window `script-src`; only `'wasm-unsafe-eval'` is permitted so offline Pyodide, Tesseract OCR, and future SQLite WASM runtimes execute without granting JS `eval()` to the UI DOM.
  - Student JavaScript exercises in Smarty Code run inside an air-gapped dedicated Web Worker (`public/js-sandbox-worker.js`) that deletes `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `importScripts`, `indexedDB`, `caches`, and `BroadcastChannel` before evaluating code and receives its own narrow `JS_WORKER_CSP` (`connect-src 'none'`).
  - `object-src 'none'`, `base-uri 'none'`, and `form-action 'none'` remain enforced.
- **Navigation & IPC Network Guards:**
  - `will-navigate` and `setWindowOpenHandler` route external links through `externalUrlAllowed()`, permitting only public `https://` URLs and simple `mailto:` links while blocking `http:`, `javascript:`, `data:`, `file:`, and private/LAN hosts.
  - `net:get` (past-paper fetcher) enforces `https:`-only and re-validates every redirect hop against `publicUrlAllowed()` (blocking RFC1918, loopback, link-local, CGNAT `100.64.0.0/10`, and IPv6-mapped private addresses).

---

## 3. DOM & XSS Sanitization (`src/sanitize.js`, `src/visuals.js`, `src/documents.js`, `src/main.js`)

- **Centralized `DOMPurify` (`^3.4.17`) Gate (`src/sanitize.js`):**
  - Every HTML/SVG sink routes through `dompurify`:
    - **AI Markdown & Smarty Answers (`fmtAnswer` -> `sanitizeRichHtml`):** strips `<script>`, `<iframe>`, `<object>`, `<embed>`, `<form>`, `<img onerror=...>`, external `<a>`/`<img>` auto-loads, and all `on*` event attributes.
    - **Inline SVG (`sanitizeSvg` -> `sanitizeSvgMarkup`):** strips `<foreignObject>`, `<script>`, `<style>`, `<a>`, `href`, `xlink:href`, and event handlers.
    - **Mermaid Diagrams (`hydrateDiagrams` -> `sanitizeMermaidSvg`):** renders with `securityLevel: 'strict'` and `htmlLabels: false`, then passes SVG + `<foreignObject>` through `DOMPurify` forbidding `<script>`, `<img>`, `<a>`, `href`, `xlink:href`, and `on*` attributes.
    - **KaTeX Math (`mathHTML` -> `sanitizeMathHtml`):** renders with `trust: false`, then sanitizes HTML + MathML output via `DOMPurify`.
    - **PDF / TXT / DOCX Section Previews (`paras` -> `sanitizePreviewHtml`; Mammoth DOCX -> `sanitizeDocxHtml`):** sanitizes converted HTML before `DOMParser` extraction and before DOM insertion.
  - **Dynamic External Links (`safeExternalUrl`):** Exam profile source URLs, Wikimedia Commons metadata URLs, Smarty web-search citation links, and Developer issue links are validated to allow only `https:` (and `mailto:` where applicable).

---

## 4. Client-Visible Proxy Tokens & Secret Hygiene

- **Build & Git Leak Guards (`.gitignore` & `scripts/check-public.mjs`):**
  - `.gitignore` excludes `*.jks`, `*.keystore`, `*.p12`, `*.pfx`, `.env`, `.env.local`, and `.env.*.local`.
  - `scripts/check-public.mjs` blocks any `.jks`/`.keystore`/`.p12`/`.pfx` file as well as `AIza...`, `gsk_...`, `sk-...`, `GOCSPX-...`, `1//...` tokens and non-grievance personal emails from `dist/` and `dist-web/`.
- **Disclosure on `freeToken` and `VITE_PRVLAR_PROXY_TOKEN` (Non-Secret Client Tokens):**
  - `public/config.json` (`freeToken`) and `.env.production` (`VITE_PRVLAR_PROXY_TOKEN`) are **static, client-visible application identifiers — NOT confidential secrets**.
  - Anyone inspecting the web bundle or APK can read a client-shipped token. Therefore:
    1. Real provider API keys (`GEMINI_KEY`) never ship in the client; they live exclusively in Google Apps Script `ScriptProperties`.
    2. Privileged owner actions (`listReports`, `approveRelease`) never trust `APP_TOKEN` alone; they verify a signed Google OAuth `idToken` server-side against `ALLOWED_AUD` and `OWNER_EMAILS`.
    3. Rate limits (`DEVICE_LIMIT`, `ANON_LIMIT`, `GLOBAL_LIMIT`, `MINUTE_LIMIT`) bound abuse on the free tier.
    4. **Planned Upgrade (Milestone 2.5):** Static `freeToken` / `VITE_PRVLAR_PROXY_TOKEN` gating will be replaced in **Milestone 2.5** by hardened server-side session/account attestation and abuse controls.
