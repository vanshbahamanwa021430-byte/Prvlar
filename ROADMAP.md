# Prvlar roadmap

## Shipped in 0.10.0
- **Modular codebase architecture:** Reorganized `src/`, `src/styles/`, and `tests/` into domain modules (`core`, `ai`, `study`, `exams`, `code`, `cloud`, `notes`, `ui`, `styles`) with recursive syntax/test runners and consolidated CI workflows.
- **Study Notes:** Block-based notes with pressure-sensitive handwriting (`perfect-freehand` wet/dry pen, highlighter, stroke/pixel eraser, four paper styles), Android ML Kit / offline canvas document scanner, handwriting recognition bridge with OCR fallback, and unified search.
- **Smarty (Lumina Orb & Guide Mode):** Animated Lumina Orb character icon and a Play-Store-safe, DOM-only multi-step UI guidance engine (`POINT`, `CLICK`, `TYPE`, `SCROLL_DOWN`, `DONE`) with safety guardrails around destructive actions, secret inputs, and external payment/account links.
- **4-Route Intent Router & 3-Layer Safety Pipeline:** Intent routing across `HUMAN_SAFETY_BLOCK`, `APP_SECURITY_BLOCK`, `APP_AND_DOCS`, and `HUMAN_INTELLIGENCE`, with crisis helpline cards, high-risk educational guardrails, `userId`-scoped RAG isolation, and sensitive-output redaction.
- **Reliability & Bug Fixes:** Delete tombstones and PDF blob pruning across sync, Welcome gate / OAuth state hardening, keyboard-aware floating Smarty button, inline PDF topic figures with garbled-font per-page OCR, and unified offline-queued report delivery.

## Coming next
- **Device verification & store readiness:** Full real-device Android APK and Windows installer smoke testing on `0.10.0`, release signing, and store packaging checks.
- **Smarter study coaching:** Deeper screen-aware Smarty workflows connecting Study Notes, Flashcards, Practice Tests, and revision plans.
- **Expanded note workflows:** Additional export/import polish, handwriting ergonomics, and audio/voice-note exploration.
