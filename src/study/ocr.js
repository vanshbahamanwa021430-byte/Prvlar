// On-device OCR for scanned PDFs and photos (tesseract.js, Apache-2.0). Engine, worker and English data ship
// inside the app under /ocr/, so it works offline. One shared worker; progress goes to a listener; cancellable.
// 0.9.10 perf: the OCR engine's loader is fetched on first scan, not at app start.

import { isGarbledText } from './pdflayout.js';

const BASE = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || './';
const abs = p => new URL(BASE + p, location.href).href;
let workerP = null, listener = () => {}, cancelled = false;
export const onOcrProgress = fn => { listener = fn || (() => {}); };
export const cancelOcr = () => { cancelled = true; };
export const needsOcr = (text, pages = 1) => String(text || '').replace(/\s+/g, '').length < Math.max(60, 40 * pages) || isGarbledText(text);

function worker() {
  workerP ??= import('tesseract.js').then(({ createWorker }) => createWorker('eng', 1, {
    workerPath: abs('ocr/worker.min.js'), corePath: abs('ocr/'), langPath: abs('ocr/'), gzip: false, cacheMethod: 'none',
    workerBlobURL: false, logger: m => { if (m.status === 'recognizing text' && cur) listener({ ...cur, pagePct: m.progress }); }
  })).catch(e => { workerP = null; throw e; });
  return workerP;
}
let cur = null;
const check = () => { if (cancelled) { cancelled = false; cur = null; listener(null); throw Error('OCR cancelled.'); } };

// OCR a selected subset of 1-based page numbers from a pdf.js document (for hybrid PDFs with some scanned/garbled pages).
// Returns Map<pageNumber, { text, lines: [{ text, y0, y1 }] }>.
export async function ocrPdfPages(pdf, pageNumbers, { name = 'PDF', maxPages = 40, capped = false } = {}) {
  const uniq = [...new Set((pageNumbers || []).map(Number).filter(p => Number.isInteger(p) && p >= 1 && p <= pdf.numPages))].sort((a, b) => a - b);
  const list = uniq.slice(0, maxPages);
  const out = new Map();
  if (!list.length) return out;
  cancelled = false;
  try {
    cur = { name, page: 0, pages: list.length, pagePct: 0, capped: capped || uniq.length > maxPages }; listener(cur);
    const w = await worker();
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      check(); cur = { ...cur, page: i + 1, pagePct: 0 }; listener(cur);
      const page = await pdf.getPage(p), vp = page.getViewport({ scale: 2 });
      const canvas = document.createElement('canvas'); canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
      const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      check();
      const { data } = await w.recognize(canvas);
      out.set(p, {
        text: String(data.text || '').trim(),
        lines: (data.lines || []).map(l => ({ text: String(l.text || '').trim(), y0: l.bbox.y0 / 2, y1: l.bbox.y1 / 2 }))
      });
      canvas.width = canvas.height = 0;
    }
  } finally { cur = null; listener(null); }
  return out;
}

// pdf: a pdf.js document. Returns array of page texts (pages over the cap are left empty).
export async function ocrPdf(pdf, { maxPages = 30, name = 'PDF' } = {}) {
  const n = Math.min(pdf.numPages, maxPages);
  const map = await ocrPdfPages(pdf, Array.from({ length: n }, (_, i) => i + 1), { name, maxPages, capped: pdf.numPages > maxPages });
  const out = []; out.lines = [];
  for (let i = 1; i <= n; i++) {
    const entry = map.get(i);
    out.push(entry ? entry.text : '');
    out.lines[i - 1] = entry ? entry.lines : [];
  }
  return out;
}
export async function ocrImage(blob, name = 'Image') {
  cancelled = false; cur = { name, page: 1, pages: 1, pagePct: 0 }; listener(cur);
  try { const w = await worker(); const { data } = await w.recognize(blob); return String(data.text || '').trim(); } finally { cur = null; listener(null); }
}
