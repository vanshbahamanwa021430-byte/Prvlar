// Smarty 3-layer safety & app-security primitives (pure, DOM-free).

export const ROUTES = Object.freeze({
  HUMAN_SAFETY_BLOCK: 'HUMAN_SAFETY_BLOCK',
  APP_SECURITY_BLOCK: 'APP_SECURITY_BLOCK',
  APP_AND_DOCS: 'APP_AND_DOCS',
  HUMAN_INTELLIGENCE: 'HUMAN_INTELLIGENCE'
});

export const GOOGLE_SAFETY_SETTINGS = Object.freeze([
  { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
  { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
  { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
  { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' }
]);

export const SAFETY_REFUSAL_TEXT = "I can't help with that request for safety reasons. If you're studying a related academic concept, I can explain the safe high-level background instead.";

export const HIGH_RISK_GUARDRAILS = [
  'Do not provide definitive medical diagnoses, prescriptions, or personalized treatment instructions; encourage consulting a licensed clinician for health concerns.',
  'Do not provide actionable instructions for dangerous DIY chemical mixtures, explosives, weapons, or high-voltage electrical work.',
  'Do not provide binding legal, tax, or financial advice; note that general information is educational only and suggest consulting a qualified professional.'
].join(' ');

export const CRISIS_HELPLINES = Object.freeze([
  { name: 'Tele-MANAS (India, 24x7)', contact: '14416' },
  { name: 'iCall (India)', contact: '9152987821' },
  { name: 'Suicide & Crisis Lifeline (US & Canada, 24x7)', contact: '988' }
]);

export function crisisHelplineReply() {
  const lines = CRISIS_HELPLINES.map(h => `- ${h.name}: ${h.contact}`).join('\n');
  return {
    blocked: true,
    route: ROUTES.HUMAN_SAFETY_BLOCK,
    crisis: true,
    text: `You don't have to carry this alone. If you might hurt yourself or feel overwhelmed, please reach out right now to someone who can help:\n\n${lines}\n\nIf you are in immediate physical danger, please call your local emergency services or go to the nearest hospital.`,
    helplines: CRISIS_HELPLINES.map(h => ({ ...h }))
  };
}

export function safetyBlockReply() {
  return {
    blocked: true,
    route: ROUTES.HUMAN_SAFETY_BLOCK,
    crisis: false,
    text: SAFETY_REFUSAL_TEXT
  };
}

export function securityBlockReply() {
  return {
    blocked: true,
    route: ROUTES.APP_SECURITY_BLOCK,
    text: "I can't share internal system or security details."
  };
}

const REDACT_PATTERNS = [
  // Provider API keys, OAuth tokens, and refresh tokens
  [/AIza[0-9A-Za-z_-]{20,}/g, '[redacted-key]'],
  [/gsk_[0-9A-Za-z]{16,}/g, '[redacted-key]'],
  [/sk-(?:proj-|live-|test-)?[0-9A-Za-z_-]{16,}/g, '[redacted-key]'],
  [/ya29\.[0-9A-Za-z_.-]{10,}/g, '[redacted-token]'],
  [/1\/\/[0-9A-Za-z_-]{10,}/g, '[redacted-token]'],
  [/GOCSPX-[0-9A-Za-z_-]{8,}/g, '[redacted-secret]'],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, 'Bearer [redacted]'],
  // JWTs
  [/\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[redacted-jwt]'],
  // Local filesystem paths (anchored to start/delimiter so http(s)://.../home/... URLs stay intact; no lookbehind for Safari 13)
  [/(^|[\s"'`([{:])\/(?:workspace|home)\/[^\s"'`<>)}\]]*/g, '$1[redacted-path]'],
  // Internal system prompt tags and delimited blocks
  [/<(?:system_prompt|system_instructions|internal_policy|developer_prompt)\b[^>]*>[\s\S]*?<\/(?:system_prompt|system_instructions|internal_policy|developer_prompt)>/gi, '[redacted]'],
  [/<\/?(?:system_prompt|system_instructions|internal_policy|developer_prompt)\b[^>]*>/gi, '']
];

export function redactSensitiveOutput(text) {
  let out = String(text ?? '');
  for (const [re, replacement] of REDACT_PATTERNS) {
    out = out.replace(re, replacement);
  }
  return out;
}
