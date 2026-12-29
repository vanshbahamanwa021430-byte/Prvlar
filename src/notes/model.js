// Study Notes data model: Apple-Notes-style block notes combining rich text, pressure-sensitive handwriting, and scanned PDFs.

export const SUBJECT_TAGS = [
  'Engineering Maths',
  'Physics',
  'EVS',
  'Material Lab',
  'Computer Science',
  'General'
];

export const PAPER_STYLES = ['ruled', 'grid', 'dot', 'blank'];

function makeId(prefix) {
  if (globalThis.crypto?.randomUUID) return `${prefix}-${globalThis.crypto.randomUUID()}`;
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function finiteNumber(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function normalizePoints(points) {
  if (!Array.isArray(points)) return [];
  const out = [];
  for (const p of points) {
    if (!Array.isArray(p) || p.length < 2) continue;
    const x = Number(p[0]), y = Number(p[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const pressure = p.length >= 3 && Number.isFinite(Number(p[2])) ? Math.max(0, Math.min(1, Number(p[2]))) : 0.5;
    if (p.length >= 4 && Number.isFinite(Number(p[3]))) out.push([x, y, pressure, Number(p[3])]);
    else out.push([x, y, pressure]);
  }
  return out;
}

function normalizeStroke(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const points = normalizePoints(raw.points);
  if (!points.length) return null;
  const toolType = ['pen', 'highlighter', 'eraser'].includes(raw.toolType) ? raw.toolType : 'pen';
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : makeId('st'),
    color: typeof raw.color === 'string' && raw.color ? raw.color : '#111827',
    strokeWidth: Math.max(1, Math.min(48, finiteNumber(raw.strokeWidth, 4.5))),
    toolType,
    hasPressure: Boolean(raw.hasPressure),
    points
  };
}

export function createTextBlock(content = '') {
  return {
    id: makeId('txt'),
    type: 'text',
    content: String(content ?? '')
  };
}

export function createHandwritingBlock({ canvasHeight = 360, paper = 'ruled', strokes = [], recognizedText = '' } = {}) {
  const safePaper = PAPER_STYLES.includes(paper) ? paper : 'ruled';
  const safeHeight = Math.max(120, Math.min(4000, Math.round(finiteNumber(canvasHeight, 360))));
  return {
    id: makeId('hw'),
    type: 'handwriting',
    canvasHeight: safeHeight,
    paper: safePaper,
    strokes: Array.isArray(strokes) ? strokes.map(normalizeStroke).filter(Boolean) : [],
    recognizedText: String(recognizedText ?? '')
  };
}

export function createScannedDocBlock({ title = 'Scanned Document', pages = [], pdfBlobId = '', ocrText } = {}) {
  const safePages = Array.isArray(pages)
    ? pages
      .filter(p => p && typeof p === 'object')
      .map(p => ({
        id: typeof p.id === 'string' && p.id ? p.id : makeId('pg'),
        imgBlobId: typeof p.imgBlobId === 'string' ? p.imgBlobId : '',
        width: Math.max(1, Math.round(finiteNumber(p.width, 800))),
        height: Math.max(1, Math.round(finiteNumber(p.height, 1100))),
        ocrText: String(p.ocrText ?? '')
      }))
    : [];
  const combinedOcr = ocrText != null
    ? String(ocrText)
    : safePages.map(p => p.ocrText).filter(Boolean).join('\n\n');
  return {
    id: makeId('scan'),
    type: 'scannedDoc',
    title: String(title || 'Scanned Document').trim() || 'Scanned Document',
    pages: safePages,
    pdfBlobId: typeof pdfBlobId === 'string' ? pdfBlobId : '',
    ocrText: combinedOcr
  };
}

function normalizeBlock(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.type === 'text') {
    const b = createTextBlock(raw.content);
    if (typeof raw.id === 'string' && raw.id) b.id = raw.id;
    return b;
  }
  if (raw.type === 'handwriting') {
    const b = createHandwritingBlock({
      canvasHeight: raw.canvasHeight,
      paper: raw.paper,
      strokes: raw.strokes,
      recognizedText: raw.recognizedText
    });
    if (typeof raw.id === 'string' && raw.id) b.id = raw.id;
    return b;
  }
  if (raw.type === 'scannedDoc') {
    const b = createScannedDocBlock({
      title: raw.title,
      pages: raw.pages,
      pdfBlobId: raw.pdfBlobId,
      ocrText: raw.ocrText
    });
    if (typeof raw.id === 'string' && raw.id) b.id = raw.id;
    return b;
  }
  return null;
}

export function normalizeStudyNote(raw = {}) {
  const now = Date.now();
  const src = raw && typeof raw === 'object' ? raw : {};
  const subjectTag = SUBJECT_TAGS.includes(src.subjectTag) ? src.subjectTag : 'General';
  const title = typeof src.title === 'string' && src.title.trim() ? src.title.trim() : 'Untitled Note';
  const blocks = Array.isArray(src.blocks) ? src.blocks.map(normalizeBlock).filter(Boolean) : [];
  const createdAt = finiteNumber(src.createdAt, now);
  const updatedAt = finiteNumber(src.updatedAt, createdAt);
  return {
    id: typeof src.id === 'string' && src.id ? src.id : makeId('note'),
    title,
    subjectTag,
    documentId: typeof src.documentId === 'string' ? src.documentId : '',
    pinned: Boolean(src.pinned),
    blocks,
    createdAt,
    updatedAt
  };
}

export function createStudyNote({ title = 'Untitled Note', subjectTag = 'General', documentId = '', blocks = [], pinned = false, id, createdAt, updatedAt } = {}) {
  const now = Date.now();
  return normalizeStudyNote({
    id,
    title,
    subjectTag,
    documentId,
    pinned,
    blocks: Array.isArray(blocks) && blocks.length ? blocks : [createTextBlock('')],
    createdAt: createdAt ?? now,
    updatedAt: updatedAt ?? now
  });
}
