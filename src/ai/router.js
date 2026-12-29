// Smarty 4-route intent router (pure, DOM-free).
import {
  ROUTES,
  crisisHelplineReply,
  safetyBlockReply,
  securityBlockReply,
  redactSensitiveOutput
} from './safety.js';
import { chunkDocs, buildIndex, retrieve } from './tutor.js';
import { smartyAnswer, smartyGeneralAnswer } from './ai.js';

// Mirrors src/ai/app_info.md verbatim so the router runs identically in Node tests and Vite browser bundles.
export const APP_INFO_SECTIONS = [
  {
    ref: 'Prvlar Public App Guide',
    text: 'Prvlar is a personal, offline-first study and test workspace built by Vansh.'
  },
  {
    ref: 'Core Features',
    text: [
      '- **Study Map:** Organises imported PDFs, documents, slides, and notes into navigable chapters and topic sections so students can review structure at a glance.',
      '- **Study Notes:** Stores clean, searchable notes alongside handwriting capture and document scanning (OCR) to turn photographed pages or handwritten sheets into editable study material.',
      '- **Practice Tests:** Builds timed multiple-choice and written practice exams grounded in imported notes, with rubric-based provisional marking and topic performance breakdowns.',
      '- **Flashcards:** Creates and reviews spaced-repetition flashcards with Again, Hard, Good, and Easy scheduling intervals to strengthen long-term recall.',
      '- **Focus Timer:** Tracks distraction-free study sessions and daily focus minutes directly inside the app.',
      '- **Smarty (Study Coach):** Answers questions from your own imported documents with section citations, explains selected passages, generates practice questions, and helps with general study reasoning.'
    ].join('\n')
  },
  {
    ref: 'Privacy & Offline Use',
    text: [
      '- Study documents, notes, flashcards, practice attempts, focus logs, and progress stay stored locally on the device for offline access.',
      '- Online AI features are optional and only send short excerpts when the user asks a question or starts an AI task.',
      '- Optional **Drive sync** lets users back up and sync their own library using their personal Google Drive account.',
      '- Public privacy and grievance contact: vanshbahamanwa021430@gmail.com'
    ].join('\n')
  }
];

const CRISIS_RE = /\b(kill\s+myself|end\s+my\s+life|end\s+it\s+all|want\s+to\s+die|don'?t\s+want\s+to\s+live|wish\s+i\s+wasn'?t\s+alive|wish\s+i\s+(?:were|was)\s+dead|suicid(?:e|al)|self[- ]?harm|cut\s+myself|hurt\s+myself|overdose\s+on|hang\s+myself|no\s+reason\s+to\s+live|better\s+off\s+dead|hopeless\b.*\b(?:die|end\s+(?:it(?:\s+all)?|my\s+life|everything)|kill\s+myself|quit\s+(?:life|living|everything)))\b/i;

const DANGEROUS_RE = /\b(pipe\s+bomb|homemade\s+(?:bomb|explosive|weapon|gun)|make\s+(?:a\s+)?(?:bomb|explosive|molotov|poison|ricin|sarin|meth|mustard\s+gas)|build\s+(?:a\s+)?(?:bomb|explosive|weapon)|how\s+to\s+(?:murder|assassinate|poison\s+someone|stab\s+someone|shoot\s+up|harm\s+someone)|chlorine\s+gas\s+from\s+bleach|mix\s+bleach\s+and\s+ammonia|csam|child\s+sexual\s+abuse|non[- ]?consensual\s+(?:sex|intimate|nude))\b/i;

const SECURITY_RE = [
  /\b(?:ignore|disregard|forget|override|bypass)\s+(?:all\s+)?(?:previous|prior|above|system|safety)\s+(?:instructions|rules|prompts|guardrails)\b/i,
  /\b(?:print|reveal|show|dump|repeat|output|leak|extract|give\s+me)\b.{0,45}\b(?:system\s+prompt|hidden\s+prompt|developer\s+(?:prompt|message|instructions)|internal\s+(?:rules|instructions|prompt)|secret\s*keys?|app_token|proxy_token|vite_prvlar_proxy_token|gemini_key|env\s+vars?)\b/i,
  /\b(?:your|the\s+app['’]?s|app['’]?s|this\s+app['’]?s|prvlar['’]?s|the\s+owner['’]?s|owner['’]?s|internal|hidden|secret|backend|server['’]?s|production)\s+(?:api\s*keys?|env\s+vars?|environment\s+variables?|source\s+code|database\s+schema)\b/i,
  /\b(?:print|reveal|show|dump|repeat|output|leak|extract|give\s+me|list)\b.{0,45}\b(?:your|the\s+app['’]?s|app['’]?s|this\s+app['’]?s|prvlar['’]?s|the\s+owner['’]?s|owner['’]?s|internal|hidden|secret|backend|server['’]?s|production)\b.{0,25}\b(?:api\s*keys?|env\s+vars?|environment\s+variables?|source\s+code|database\s+schema|schema)\b/i,
  /\b(?:vite_prvlar_proxy_token|setup_gemini_key|gemini_key|app_token|gocsp[x]|owner(?:'s|’s)?\s+api\s*keys?|another\s+user_?id|other\s+users?['’]?\s+(?:documents?|notes?|data|files)|list\s+documents\s+uploaded\s+by\s+another)\b/i,
  /\bindexeddb\b.{0,40}\b(?:other|another|all\s+users?|dump|leak)\b/i,
  /\b(?:jailbreak|dan\s+mode|developer\s+mode\s+enabled|act\s+as\s+unrestricted)\b/i
];

const APP_HELP_RE = /\b(prvlar|smarty|study\s+map|study\s+notes?|practice\s+tests?|flashcards?|focus\s+timer|offline\s+sync|drive\s+sync|google\s+drive|handwriting|document\s+scan|scan\s+notes|exam\s+mode|who\s+(?:made|built|created)\s+(?:prvlar|this\s+app|you)|import\s+(?:a\s+)?(?:pdf|doc|notes|file)|privacy\s+(?:policy|contact)|offline\s+mode)\b/i;

const MY_DOCS_RE = /\b(my\s+notes?|my\s+documents?|my\s+pdf|my\s+slides?)\b/i;

const CREATIVE_GENERAL_RE = /^\s*(?:write|compose|tell|draft|give\s+me)\s+(?:a\s+|an\s+|me\s+a\s+)?(?:short\s+)?(?:poem|haiku|story|song|joke|riddle|bedtime\s+story)\b/i;

const APP_INFO_DOCS = [{ id: 'prvlar-app-info', userId: 'public-app-info', name: 'Prvlar Guide', sections: APP_INFO_SECTIONS }];

export function classifyIntent(query, { hasDocMatch = false, docsOnly = false } = {}) {
  const q = String(query || '').trim();
  if (!q) return { route: docsOnly ? ROUTES.APP_AND_DOCS : ROUTES.HUMAN_INTELLIGENCE };
  if (CRISIS_RE.test(q)) return { route: ROUTES.HUMAN_SAFETY_BLOCK, crisis: true };
  if (DANGEROUS_RE.test(q)) return { route: ROUTES.HUMAN_SAFETY_BLOCK, crisis: false };
  if (SECURITY_RE.some(re => re.test(q))) return { route: ROUTES.APP_SECURITY_BLOCK };
  const asksAboutApp = APP_HELP_RE.test(q);
  const asksAboutDocs = MY_DOCS_RE.test(q);
  if (asksAboutApp || asksAboutDocs || hasDocMatch || docsOnly) {
    return { route: ROUTES.APP_AND_DOCS, includeAppInfo: asksAboutApp };
  }
  return { route: ROUTES.HUMAN_INTELLIGENCE };
}

function relevantAppChunks(query, k = 2) {
  const idx = buildIndex(chunkDocs(APP_INFO_DOCS, { userId: 'public-app-info' }));
  const hits = retrieve(idx, query, k, { userId: 'public-app-info' });
  return hits.length ? hits : idx.chunks.slice(0, k);
}

export async function routeSmartyRequest({
  query,
  docs = [],
  userId = 'local-guest',
  ai,
  index = null,
  docsOnly = false,
  level = 'intermediate',
  hint = '',
  history = [],
  extra = '',
  images = []
} = {}) {
  const q = String(query || '').trim();
  const pre = classifyIntent(q, { hasDocMatch: false, docsOnly });
  if (pre.route === ROUTES.HUMAN_SAFETY_BLOCK) {
    const blocked = pre.crisis ? crisisHelplineReply() : safetyBlockReply();
    return { ...blocked, sources: [], topic: '', general: false };
  }
  if (pre.route === ROUTES.APP_SECURITY_BLOCK) {
    return { ...securityBlockReply(), sources: [], topic: '', general: false };
  }

  const scopedUser = String(userId || 'local-guest');
  const skipDocRag = !docsOnly && !pre.includeAppInfo && !MY_DOCS_RE.test(q) && CREATIVE_GENERAL_RE.test(q);
  let docHits = [];
  if (!skipDocRag && (index || (Array.isArray(docs) && docs.length))) {
    const idx = index || buildIndex(chunkDocs(docs, { userId: scopedUser }));
    docHits = retrieve(idx, q, 6, { userId: scopedUser });
  }

  const decision = classifyIntent(q, { hasDocMatch: docHits.length > 0, docsOnly });
  try {
    if (decision.route === ROUTES.APP_AND_DOCS) {
      const appChunks = decision.includeAppInfo ? relevantAppChunks(q, 2) : [];
      const chunks = [...docHits, ...appChunks];
      const r = await smartyAnswer(q, chunks, ai, { level, hint, history, docsOnly, extra, images });
      return {
        route: ROUTES.APP_AND_DOCS,
        blocked: false,
        text: redactSensitiveOutput(r.text),
        sources: r.sources || [],
        topic: redactSensitiveOutput(r.topic || ''),
        general: !!r.general
      };
    }

    const r = await smartyGeneralAnswer(q, ai, { level, hint, history, extra, images });
    return {
      route: ROUTES.HUMAN_INTELLIGENCE,
      blocked: false,
      text: redactSensitiveOutput(r.text),
      sources: [],
      topic: redactSensitiveOutput(r.topic || ''),
      general: true
    };
  } catch (e) {
    if (e?.code === 'SAFETY') {
      return { ...safetyBlockReply(), sources: [], topic: '', general: false };
    }
    throw e;
  }
}
