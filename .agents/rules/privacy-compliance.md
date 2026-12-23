---
trigger: model_decision
description: Apply whenever designing, modifying, or reviewing age gates, consent screens, privacy/legal notices, AI/crash/answer reporting, cloud sync, Apps Script proxy endpoints, or data retention/deletion flows.
---

# Privacy & Regulatory Compliance Rules (India DPDP 2025 + FTC COPPA 2025)

1. **India DPDP Act 2023 & DPDP Rules 2025 (`G.S.R. 846(E)`):**
   - Timeline anchor: Rule 4 (Consent Managers) active Nov 13, 2026; 18-month main operational compliance milestone counted as May 13, 2027.
   - **Under-18 Definition:** Under Indian law, any individual under 18 years of age is a child (`Section 2(f)`).
   - **No Assumed Exemption:** Assume Prvlar does **NOT** qualify for the Rule 12 / Fourth Schedule Part A educational-institution exemption (which applies narrowly to registered educational institutions, not direct-to-student consumer study apps) unless qualified Indian legal counsel confirms otherwise in writing. Note that `Section 9(2)` (prohibition on processing likely to cause detrimental effect to a child's well-being) and security safeguards are never exempt.
   - **Verifiable Consent / Feature Gating:** Until a compliant verifiable parental consent (VPC) mechanism is live for minors, online AI transmission, Google Sign-In / Drive sync, crash auto-reporting, and remote `"Report AI answer"` uploads must remain blocked for non-adult brackets (`u13`, `t13_17`), while 100% of offline study features remain unlocked.

2. **FTC COPPA 2025 Final Rule (Compliance Deadline Passed Apr 22, 2026):**
   - **Strictly Neutral Age Screen:** Never use a binary `"I'm 18 or older"` checkbox, pre-checked defaults, or nudging copy that hints which age unlocks features. Present a neutral age-bracket or year/age selector with no default selection.
   - **Data Minimization:** Store **only** the coarse age-bracket enum (`'u13' | 't13_17' | 'a18p'`) and local check date / cooldown metadata — **NEVER** store raw date of birth (`DOB`). Prevent immediate bracket-flipping bypasses after a minor selection via local cooldown.

3. **Notices, Unbundled Consent, Withdrawal & Retention:**
   - **Standalone Bilingual Notices (`EN` / `HI`):** Provide clear, standalone itemized notices in plain English and Hindi stating exact data items processed, specific purpose, where data goes, and grievance officer/contact details (`vanshbahamanwa021430@gmail.com`) + Data Protection Board complaint rights.
   - **Unbundled Toggles & 1-Tap Withdrawal:** Separate toggles for (a) online AI prompts, (b) Google Drive `appDataFolder` sync, and (c) opt-in problem/crash/AI-answer reports. Withdrawing consent must take 1 tap in Settings and immediately halt network transmission.
   - **Finite Retention & Server Logs:** Define finite TTLs for user reports/sync tombstones; maintain minimum 1-year server-side security/access audit logs on proxy endpoints (counts/hashes only, never raw study documents) per DPDP Rules `6(1)(e)` & `8(3)`; keep incident/breach runbook aligned with 72-hour detailed reporting readiness under Rule `7(2)` (and CERT-In 6-hour security incident rules where applicable).
