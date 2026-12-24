// Centralized DOMPurify (^3.4.17) HTML/SVG/Math/Preview sanitization & safe external URL helpers (1.0 M0.2).
// Keeps dompurify in its lazy async chunk on startup while guaranteeing fail-closed sanitization before DOM insertion.

let purify = null;
let loadingPromise = null;

function isValidPurify(instance) {
  return Boolean(instance && typeof instance.sanitize === 'function' && instance.isSupported !== false);
}

export function setDOMPurifyInstance(instance) {
  if (instance === null) { purify = null; return null; }
  if (isValidPurify(instance)) purify = instance;
  return purify;
}

export const sanitizerReady = () => Boolean(purify);

export async function preloadSanitizer() {
  if (purify) return purify;
  if (!loadingPromise) {
    loadingPromise = import('dompurify').then(m => {
      const d = m.default || m;
      const cand = (d && typeof d.sanitize === 'function')
        ? d
        : (typeof d === 'function' && typeof globalThis.window !== 'undefined' ? d(globalThis.window) : null);
      if (isValidPurify(cand)) purify = cand;
      return purify;
    }).catch(() => null);
  }
  return loadingPromise;
}

// Fail-closed synchronous fallback used ONLY if a render occurs in the brief window before lazy dompurify resolves:
// allows only basic escaped text + minimal structural tags without attributes (except class/data-node/data-mmd/data-done).
const FALLBACK_TAGS = new Set([
  'p', 'br', 'ul', 'ol', 'li', 'strong', 'em', 'b', 'i', 'code', 'pre',
  'span', 'div', 'button', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'sub', 'sup'
]);

function fallbackSanitizeRich(html) {
  const s = String(html ?? '');
  const strippedBlocks = s.replace(/<(script|style|iframe|object|embed|form|svg|math)\b[\s\S]*?<\/\1>/gi, '');
  return strippedBlocks.replace(/<\/?([a-zA-Z0-9-]+)([^>]*)>/g, (full, rawTag, rawAttrs) => {
    const tag = rawTag.toLowerCase();
    if (!FALLBACK_TAGS.has(tag)) return '';
    if (full.startsWith('</')) return `</${tag}>`;
    const kept = [];
    const attrRe = /\b(class|data-node|data-mmd|data-done)\s*=\s*"([^"<>]*)"/gi;
    let m;
    while ((m = attrRe.exec(rawAttrs)) !== null) {
      kept.push(`${m[1].toLowerCase()}="${m[2].replace(/["<>]/g, '')}"`);
    }
    return kept.length ? `<${tag} ${kept.join(' ')}>` : `<${tag}>`;
  });
}

const RICH_OPTS = {
  ALLOWED_TAGS: [
    'p', 'br', 'ul', 'ol', 'li', 'strong', 'em', 'b', 'i', 'code', 'pre', 'span', 'div', 'button',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'blockquote', 'sub', 'sup',
    'svg', 'g', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse', 'text', 'tspan', 'defs', 'marker', 'foreignObject',
    'math', 'semantics', 'mrow', 'mi', 'mn', 'mo', 'msup', 'msub', 'msubsup', 'mfrac', 'msqrt', 'mroot', 'mtable', 'mtr', 'mtd', 'mtext', 'mspace', 'mover', 'munder', 'munderover', 'annotation'
  ],
  ALLOWED_ATTR: [
    'class', 'style', 'data-node', 'data-mmd', 'data-done', 'aria-hidden', 'aria-label', 'role', 'title', 'type',
    'viewBox', 'width', 'height', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'd', 'points',
    'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'transform', 'text-anchor', 'dominant-baseline', 'id', 'marker-end', 'marker-start', 'orient', 'refX', 'refY', 'markerWidth', 'markerHeight',
    'xmlns', 'display', 'encoding'
  ],
  FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'a', 'img', 'image', 'audio', 'video', 'link', 'meta'],
  FORBID_ATTR: ['href', 'xlink:href', 'src', 'srcset', 'action', 'formaction'],
  HTML_INTEGRATION_POINTS: { foreignobject: true },
  ALLOW_DATA_ATTR: false
};

export function sanitizeRichHtml(html) {
  if (!html) return '';
  return purify ? purify.sanitize(String(html), RICH_OPTS) : fallbackSanitizeRich(html);
}

export function sanitizeSvgMarkup(svg) {
  if (!svg || !purify) return '';
  return purify.sanitize(String(svg), {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ['foreignObject', 'script', 'style', 'iframe', 'object', 'embed', 'a', 'image'],
    FORBID_ATTR: ['href', 'xlink:href', 'src']
  });
}

export function sanitizeMermaidSvg(svg) {
  if (!svg || !purify) return '';
  return purify.sanitize(String(svg), {
    USE_PROFILES: { svg: true, svgFilters: true, html: true },
    ADD_TAGS: ['foreignObject'],
    HTML_INTEGRATION_POINTS: { foreignobject: true },
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'a', 'img', 'image', 'audio', 'video'],
    FORBID_ATTR: ['href', 'xlink:href', 'src', 'srcset', 'action', 'formaction']
  });
}

export function sanitizeMathHtml(html) {
  if (!html || !purify) return '';
  return purify.sanitize(String(html), {
    USE_PROFILES: { html: true, mathMl: true },
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'a', 'img'],
    FORBID_ATTR: ['href', 'xlink:href', 'src', 'srcset']
  });
}

export function sanitizePreviewHtml(html) {
  if (!html) return '';
  if (!purify) return fallbackSanitizeRich(html);
  return purify.sanitize(String(html), {
    ALLOWED_TAGS: ['p', 'br', 'strong', 'em', 'b', 'i', 'code', 'pre', 'ul', 'ol', 'li', 'span', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'table', 'thead', 'tbody', 'tr', 'th', 'td'],
    ALLOWED_ATTR: ['class'],
    ALLOW_DATA_ATTR: false
  });
}

export function sanitizeDocxHtml(html) {
  if (!html) return '';
  if (!purify) return fallbackSanitizeRich(html);
  return purify.sanitize(String(html), {
    ALLOWED_TAGS: ['p', 'br', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'strong', 'em', 'b', 'i', 'span', 'div'],
    ALLOWED_ATTR: [],
    ALLOW_DATA_ATTR: false
  });
}

// Allows only https:// and simple mailto: URLs for dynamic external links/thumbnails; rejects javascript:, data:, http:, file:, etc.
export function safeExternalUrl(rawUrl, { allowMailto = true } = {}) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    if (u.username || u.password) return '';
    if (u.protocol === 'https:') return u.toString();
    if (allowMailto && u.protocol === 'mailto:' && /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.pathname)) return s;
    return '';
  } catch {
    return '';
  }
}
