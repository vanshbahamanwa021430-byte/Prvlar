---
name: prvlar-verify
description: End-of-milestone verification loop for Prvlar — runs lint, syntax checks, unit tests, builds, chunk-budget diff, visual/responsive checks, and secret scans, then outputs a Walkthrough artifact with exact command results.
---

# `prvlar-verify` — Milestone Verification Skill

Run this complete verification loop at the end of **every** Prvlar milestone before committing/opening a PR or claiming completion. Never claim a check passed without fresh output from the current milestone branch.

## Verification Sequence

1. **Inspect `package.json` Scripts First**
   - Read `package.json` `"scripts"` to confirm exact script names (`lint`, `check`, `test`, `build`, `build:web`, `test:visual`, `verify:apk`, etc.).

2. **Lint & Syntax Gate**
   - Run `npm run lint` -> require `0` errors.
   - Run `npm run check` -> require exit code `0` across all listed entry/module files.

3. **Unit & Integration Test Suite**
   - Run `npm test` -> record total tests, passed count, and require `0` failures (`0` skipped regressions).

4. **Production Builds & Public Leak Scan**
   - Run `npm run build` (`dist/`) and `npm run build:web` (`dist-web/`).
   - Confirm `scripts/check-public.mjs` passes on both `dist` and `dist-web`.

5. **Bundle & Lazy-Chunk Budget Check**
   - Record the main entry JS & CSS sizes (`raw` and `gzip`) from `vite build` output and compare against the pre-milestone baseline (`delta KB`).
   - Verify heavy optional modules (`pdfjs`, `codemirror`, `tesseract`, `jszip`, `mammoth`, `mermaid`, `katex`, `sql.js`, `fzstd`, `minisearch`) remain in separate async chunks (`0 KB` unexpected entry-chunk bloat).

6. **Visual Regression & Responsive Browser Smoke Test**
   - Run `npm run test:visual` when present on the branch (Glass theme desktop + phone WebP & solid-surface fallback check).
   - Run headless/browser smoke check at desktop (`1280x800`+) and mobile (`360px`–`390px` width) verifying zero uncaught console/page errors, zero horizontal overflow, and intact keyboard/drawer behavior for touched screens.

7. **Secret & Cleartext Scan**
   - Scan tracked files and build outputs (`dist/`, `dist-web/`) confirming:
     - Zero hardcoded secrets (`AIza[0-9A-Za-z_-]{30,}`, `gsk_[0-9A-Za-z]{20,}`, `sk-[0-9A-Za-z_-]{20,}`, `GOCSPX-`, `1//`, `.jks`, `.p12`).
     - From Milestone `0.2` onward: zero `"cleartext": true` in production `capacitor.config.json` and `cleartextTrafficPermitted="false"` in release `network_security_config.xml`.

8. **Emit Milestone Walkthrough Artifact**
   - Write a Walkthrough markdown artifact summarizing:
     - Exact branch name, commit diff stat, and files created/modified.
     - Fresh exit codes and key output lines for Steps 2–7.
     - Entry & async chunk size table (`before` vs `after` vs `delta`).
     - Explicit pause prompt waiting for owner approval before starting the next milestone.
