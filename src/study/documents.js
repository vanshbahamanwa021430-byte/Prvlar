import { splitSections, outline, sourceContext, contextInfo, verifySources } from './structure.js';
import { uuid } from '../core/platform.js';
import { needsOcr, ocrPdf, ocrPdfPages, ocrImage } from './ocr.js';
import { cleanPdfText, isGarbledText, layoutText, layoutLines, pdfHeadingSections } from './pdflayout.js';
import { toLines, questionRegions } from './figures.js';
import { extractMath } from './visuals.js';

const OCR_FAIL = 'No readable text was found, even after scanning the pages for text (OCR). Try a clearer scan or photo.';

export { outline, sourceContext, contextInfo, verifySources };

let pdfjsPromise;
// pdf.js 4.x throws "No GlobalWorkerOptions.workerSrc specified" in browsers unless the worker URL is set.
function loadPdfjs() {
  pdfjsPromise ??= Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
  ]).then(([pdfjs, worker]) => { pdfjs.GlobalWorkerOptions.workerSrc = worker.default; return pdfjs; });
  return pdfjsPromise;
}

const firstLine = t => (t.split('\n').find(l => l.trim()) || '').trim();

// Convert Word HTML to text that keeps real heading levels as "#" markers.
function htmlToMarkedText(html) {
  const dom = new DOMParser().parseFromString(html, 'text/html');
  return [...dom.body.children].map(el => {
    if (/^H[1-6]$/.test(el.tagName)) return '#'.repeat(Number(el.tagName[1])) + ' ' + el.textContent.trim();
    if (el.tagName === 'UL' || el.tagName === 'OL') return [...el.children].map(li => '• ' + li.textContent.trim()).join('\n');
    if (el.tagName === 'TABLE') return [...el.querySelectorAll('tr')].map(tr => [...tr.children].map(c => c.textContent.trim()).join(' | ')).join('\n');
    return el.textContent.trim();
  }).filter(Boolean).join('\n');
}

// Does the page draw a picture (embedded image) or a lot of vector paths (circuit, graph, table rules)?
async function pageHasFigure(pdfjs, page) {
  const { fnArray } = await page.getOperatorList(), O = pdfjs.OPS; let paths = 0;
  for (const f of fnArray) { if (f === O.paintImageXObject || f === O.paintInlineImageXObject || f === O.paintImageMaskXObject) return true; if (f === O.constructPath) paths++; }
  return paths > 8;
}
const multCtm = (m1, m2) => [
  m1[0] * m2[0] + m1[2] * m2[1],
  m1[1] * m2[0] + m1[3] * m2[1],
  m1[0] * m2[2] + m1[2] * m2[3],
  m1[1] * m2[2] + m1[3] * m2[3],
  m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
  m1[1] * m2[4] + m1[3] * m2[5] + m1[5]
];
// Finds vertical figure bands ({ page, y0, y1 } in top-down scale-1 coords) via image CTM boxes and text gaps.
async function detectPageFigures(pdfjs, page, pageNum, lines, pageWidth, pageHeight) {
  const { fnArray, argsArray } = await page.getOperatorList(), O = pdfjs.OPS;
  const raw = [], stack = []; let ctm = [1, 0, 0, 1, 0, 0], paths = 0;
  const hasRichText = lines.reduce((a, l) => a + l.text.length, 0) > 120;
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i];
    if (fn === O.save) stack.push(ctm.slice());
    else if (fn === O.restore) { if (stack.length) ctm = stack.pop(); }
    else if (fn === O.transform && Array.isArray(argsArray[i]) && argsArray[i].length >= 6) ctm = multCtm(ctm, argsArray[i]);
    else if (fn === O.constructPath) paths++;
    else if (fn === O.paintImageXObject || fn === O.paintInlineImageXObject || fn === O.paintImageMaskXObject) {
      const xs = [ctm[4], ctm[0] + ctm[4], ctm[2] + ctm[4], ctm[0] + ctm[2] + ctm[4]];
      const ys = [ctm[5], ctm[1] + ctm[5], ctm[3] + ctm[5], ctm[1] + ctm[3] + ctm[5]];
      const w = Math.max(...xs) - Math.min(...xs);
      const y0 = Math.max(0, pageHeight - Math.max(...ys));
      const y1 = Math.min(pageHeight, pageHeight - Math.min(...ys));
      const h = y1 - y0;
      if (h < 36 || w < 36) continue;
      if (hasRichText && h > pageHeight * 0.92 && w > pageWidth * 0.92) continue;
      raw.push({ y0, y1 });
    }
  }
  if (!raw.length || paths > 8) {
    const minGap = Math.max(48, pageHeight * 0.08);
    const ls = [...lines].sort((a, b) => a.y0 - b.y0);
    for (let i = 1; i < ls.length; i++) {
      const gap = ls[i].y0 - ls[i - 1].y1;
      if (gap >= minGap) raw.push({ y0: Math.max(0, ls[i - 1].y1 + 2), y1: Math.min(pageHeight, ls[i].y0 - 2) });
    }
    if (ls.length && !raw.length) {
      const lastEnd = Math.max(...ls.map(l => l.y1));
      if (pageHeight - lastEnd >= Math.max(80, pageHeight * 0.14)) raw.push({ y0: lastEnd + 2, y1: pageHeight - 16 });
    }
  }
  raw.sort((a, b) => a.y0 - b.y0);
  const merged = [];
  for (const b of raw) {
    const prev = merged[merged.length - 1];
    if (prev && b.y0 <= prev.y1 + 16) prev.y1 = Math.max(prev.y1, b.y1);
    else merged.push({ y0: b.y0, y1: b.y1 });
  }
  return merged.filter(b => b.y1 - b.y0 >= 28).slice(0, 6).map(b => ({ page: pageNum, y0: Math.round(b.y0), y1: Math.round(b.y1) }));
}
// Renders a horizontal band of a page (top-down units at scale 1) to a JPEG data URL.
export async function cropPage(page, y0, y1, scale = 2) {
  const vp = page.getViewport({ scale }), top = Math.max(0, (y0 - 6) * scale), h = Math.min(vp.height, (y1 + 4) * scale) - top;
  if (h < 20) return null;
  const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(h);
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp, transform: [1, 0, 0, 1, 0, -top] }).promise;
  const url = c.toDataURL('image/jpeg', 0.78); c.width = c.height = 0; return url;
}
// Renders one or more vertical bands (or full pages) of a stored PDF with a single pdf.js document load.
// regions: [{ key?, page, y0?, y1?, scale? }]. Returns Map<key, dataUrl | null>.
export async function cropPdfRegions(bytes, regions, { scale = 1.6, onResult = null, loadPdf = null, renderRegion = cropPage } = {}) {
  const out = new Map();
  if (!Array.isArray(regions) || !regions.length) return out;
  const pdf = loadPdf
    ? await loadPdf(bytes)
    : await (await loadPdfjs()).getDocument({ data: bytes.slice ? bytes.slice(0) : bytes, disableFontFace: true, isEvalSupported: false }).promise;
  const pageCache = new Map();
  try {
    for (let i = 0; i < regions.length; i++) {
      const r = regions[i], key = r.key ?? i;
      let url = null;
      try {
        let page = pageCache.get(r.page);
        if (!page) { page = await pdf.getPage(r.page); pageCache.set(r.page, page); }
        const vp = page.getViewport({ scale: 1 });
        url = await renderRegion(page, r.y0 ?? 0, r.y1 ?? vp.height, r.scale ?? scale);
      } catch { url = null; }
      const val = url || null;
      out.set(key, val);
      if (onResult) onResult(key, val);
    }
  } finally {
    await pdf.destroy();
  }
  return out;
}
// Renders a vertical band (or full page) of a stored PDF as a JPEG data URL.
export async function cropPdfRegion(bytes, pageNum, y0, y1, scale = 1.6) {
  const res = await cropPdfRegions(bytes, [{ key: 0, page: pageNum, y0, y1, scale }]);
  return res.get(0) ?? null;
}
const defaultEsc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TABLE_SEP_RE = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?\s*$/;
const LIST_ITEM_RE = /^\s*[-•*]\s+/;
function splitPipeRow(line) {
  const s = String(line || '').trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells = []; let cur = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') { cur += '|'; i++; }
    else if (s[i] === '|') { cells.push(cur.trim()); cur = ''; }
    else cur += s[i];
  }
  cells.push(cur.trim());
  return cells;
}
// Formats section body text as clean HTML: pipe tables, bullet lists, paragraphs, and rendered math without raw $$ or | --- |.
export function formatSectionHTML(text, { esc = defaultEsc, mathHTML = () => '', visualsReady = () => false } = {}) {
  const { text: masked, math } = extractMath(String(text ?? ''));
  const renderMath = idx => {
    const m = math[idx];
    if (!m) return '';
    if (visualsReady()) {
      const rendered = mathHTML(m.tex, m.display);
      if (rendered) return rendered;
    }
    return `<code class="${m.display ? 'math-block' : 'math-inline'}">${esc(m.tex)}</code>`;
  };
  const inline = s => esc(s).replace(/\u0001(\d+)\u0001/g, (_, i) => renderMath(Number(i)));
  const lines = masked.replace(/\r\n?/g, '\n').split('\n');
  const out = []; let para = [], i = 0;
  const flushPara = () => {
    if (!para.length) return;
    out.push(`<p>${para.map(inline).join('<br>')}</p>`);
    para = [];
  };
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { flushPara(); i++; continue; }
    // Markdown pipe table: header row + separator row + 0+ body rows
    if (line.includes('|') && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1])) {
      flushPara();
      const head = splitPipeRow(line);
      const body = [];
      let j = i + 2;
      while (j < lines.length && lines[j].trim() && lines[j].includes('|')) { body.push(splitPipeRow(lines[j])); j++; }
      const thead = `<thead><tr>${head.map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead>`;
      const tbody = body.length ? `<tbody>${body.map(r => `<tr>${head.map((_, ci) => `<td>${inline(r[ci] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody>` : '';
      out.push(`<div class="doc-table-wrap"><table class="doc-table">${thead}${tbody}</table></div>`);
      i = j;
      continue;
    }
    // Bullet list (- , • , * )
    if (LIST_ITEM_RE.test(line)) {
      flushPara();
      const items = [];
      while (i < lines.length && LIST_ITEM_RE.test(lines[i])) { items.push(lines[i].replace(LIST_ITEM_RE, '')); i++; }
      out.push(`<ul>${items.map(it => `<li>${inline(it)}</li>`).join('')}</ul>`);
      continue;
    }
    // Standalone display math block
    const dm = line.trim().match(/^\u0001(\d+)\u0001$/);
    if (dm && math[Number(dm[1])]?.display) {
      flushPara();
      out.push(`<div class="doc-math">${renderMath(Number(dm[1]))}</div>`);
      i++;
      continue;
    }
    para.push(line);
    i++;
  }
  flushPara();
  return out.join('');
}
// Figures of past-paper questions: each question region with a drawing is cropped to an image.
async function paperFigures(pdfjs, pdf, ocrLines, maxPages = 12) {
  const figs = [];
  for (let i = 1; i <= Math.min(pdf.numPages, maxPages); i++) {
    const page = await pdf.getPage(i), vp = page.getViewport({ scale: 1 });
    if (!ocrLines && !await pageHasFigure(pdfjs, page)) continue;
    const lines = ocrLines ? (ocrLines[i - 1] || []) : toLines((await page.getTextContent()).items.map(t => ({ text: t.str, x: t.transform[4], y0: vp.height - t.transform[5] - (t.height || 10), y1: vp.height - t.transform[5] })));
    for (const r of questionRegions(lines, vp.height)) if (r.figure && figs.length < 24) { const img = await cropPage(page, r.y0, r.y1); if (img) figs.push({ id: `F${figs.length + 1}`, page: i, q: r.q, text: r.text, img }); }
  }
  return figs;
}
// Pages of a document that contain a figure (for showing the page next to an answer).
export async function figurePages(bytes, maxPages = 80) {
  const pdfjs = await loadPdfjs(), pdf = await pdfjs.getDocument({ data: bytes.slice ? bytes.slice(0) : bytes, disableFontFace: true, isEvalSupported: false }).promise, out = [];
  try { for (let i = 1; i <= Math.min(pdf.numPages, maxPages); i++) if (await pageHasFigure(pdfjs, await pdf.getPage(i))) out.push(i); } finally { await pdf.destroy(); }
  return out;
}
// Renders one page of a stored PDF as an image.
export async function renderPdfPage(bytes, n, scale = 1.6) {
  return cropPdfRegion(bytes, n, 0, undefined, scale);
}

// Text of a PDF (for past-paper analysis). Returns { text, pages, ocr, figures? }.
export async function pdfText(bytes, opts = {}) {
  const pdfjs = await loadPdfjs();
  const pdf = await pdfjs.getDocument({ data: bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), disableFontFace: true, useSystemFonts: true, isEvalSupported: false }).promise;
  const rawOut = [], out = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const c = await (await pdf.getPage(i)).getTextContent();
    const raw = c.items.map(x => x.str + (x.hasEOL ? '\n' : ' ')).join('').replace(/[ \t]+\n/g, '\n').trim();
    rawOut.push(raw);
    out.push(cleanPdfText(raw));
  }
  const pages = pdf.numPages; let ocr = false;
  // Scanned or garbled paper: read the page images on the device instead.
  let ocrLinesOf = null;
  if (needsOcr(rawOut.join(''), pages)) { try { const t = await ocrPdf(pdf, { maxPages: 12, name: opts.name || 'Paper' }); if (!needsOcr(t.join(''), 1)) { out.splice(0, out.length, ...t.map(cleanPdfText)); ocr = true; ocrLinesOf = t.lines || []; } } catch (e) { if (/cancel/i.test(e.message)) { await pdf.destroy(); throw e; } } }
  let figures;
  if (opts.figures) try { figures = await paperFigures(pdfjs, pdf, ocr ? ocrLinesOf : null); } catch { figures = []; }
  await pdf.destroy();
  return { text: out.join('\n\n'), pages, ocr, figures };
}

export async function parseFile(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  let sections = [], pdfBytes = null, pages = 0; const figPages = [];
  if (ext === 'txt' || ext === 'md') {
    sections = splitSections(await file.text());
  } else if (ext === 'docx') {
    const mammoth = (await import('mammoth')).default;   // perf: loaded on first DOCX import
    const { value } = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() });
    sections = splitSections(htmlToMarkedText(value));
  } else if (ext === 'pdf') {
    const pdfjs = await loadPdfjs();
    pdfBytes = new Uint8Array(await file.arrayBuffer());
    const pdf = await pdfjs.getDocument({ data: pdfBytes.slice(), disableFontFace: true, useSystemFonts: true, isEvalSupported: false }).promise;
    const pageLines = [], pageRawTexts = [], figBands = []; pages = pdf.numPages;
    for (let i = 1; i <= pdf.numPages; i++) {
      const pg = await pdf.getPage(i), vp = pg.getViewport({ scale: 1 }), c = await pg.getTextContent();
      const rawItems = c.items.map(t => ({
        str: t.str,
        x: t.transform[4],
        y: vp.height - t.transform[5],
        w: t.width || 0,
        h: Math.abs(t.height || t.transform?.[3] || 10),
        size: Math.abs(t.height || t.transform?.[3] || 0)
      }));
      const rawText = c.items.map(x => x.str + (x.hasEOL ? '\n' : ' ')).join('').replace(/[ \t]+\n/g, '\n').trim();
      pageRawTexts.push(rawText);
      const lines = layoutLines(rawItems, vp.width);
      let text = cleanPdfText(rawText);
      try { const lt = layoutText(rawItems, vp.width); if (lt.trim()) text = lt; } catch { /* plain text order */ }
      if (i <= 80) {
        try {
          if (await pageHasFigure(pdfjs, pg)) {
            figPages.push(i);
            const bands = await detectPageFigures(pdfjs, pg, i, lines, vp.width, vp.height);
            figBands.push(...bands);
          }
        } catch { /* ignore */ }
      }
      sections.push({ ref: 'Page ' + i, title: firstLine(text).slice(0, 75) || 'Page ' + i, level: 1, text, page: i, pages: [i], figures: figBands.filter(f => f.page === i) });
      pageLines.push({ n: i, lines });
    }
    const ocrTargets = [];
    for (let i = 0; i < pdf.numPages; i++) {
      if (!sections[i].text.trim() || isGarbledText(pageRawTexts[i]) || isGarbledText(sections[i].text)) ocrTargets.push(i + 1);
    }
    if (ocrTargets.length) {
      try {
        const ocrMap = await ocrPdfPages(pdf, ocrTargets.slice(0, 40), { name: file.name, maxPages: 40 });
        for (const [pNum, res] of ocrMap.entries()) {
          const cleaned = cleanPdfText(res.text);
          if (!cleaned.trim()) continue;
          const idx = pNum - 1;
          sections[idx] = { ...sections[idx], title: firstLine(cleaned).slice(0, 75) || 'Page ' + pNum, text: cleaned, ocr: true };
          // Use size: 0 on hybrid OCR lines so noisy bounding-box heights never turn into fake headings.
          pageLines[idx] = { n: pNum, lines: (res.lines || []).map(l => ({ text: cleanPdfText(l.text), size: 0, y0: l.y0 || 0, y1: l.y1 || 0 })).filter(l => l.text.trim()) };
        }
      } catch (e) {
        if (/cancel/i.test(e.message)) { await pdf.destroy(); throw Error('Scanning stopped. The document was not imported.'); }
        if (!sections.some(s => s.text.trim() && !isGarbledText(s.text))) { await pdf.destroy(); throw Error(OCR_FAIL); }
      }
    }
    if (!ocrTargets.length && needsOcr(sections.map(s => s.text).join(''), pdf.numPages)) {
      try {
        const texts = await ocrPdf(pdf, { maxPages: 40, name: file.name });
        sections = texts.map((text, j) => {
          const cleaned = cleanPdfText(text);
          return { ref: 'Page ' + (j + 1), title: firstLine(cleaned).slice(0, 75) || 'Page ' + (j + 1), level: 1, text: cleaned, ocr: true, page: j + 1, pages: [j + 1], figures: figBands.filter(f => f.page === j + 1) };
        });
      } catch (e) { await pdf.destroy(); throw Error(/cancel/i.test(e.message) ? 'Scanning stopped. The document was not imported.' : OCR_FAIL); }
    }
    if (!sections.every(s => s.ocr)) { const hs = pdfHeadingSections(pageLines, figBands); if (hs && hs.some(s => s.text || s.figures.length)) sections = hs; }   // 0.9.10: split by headings
    await pdf.destroy();
  } else if (ext === 'pptx') {
    const JSZip = (await import('jszip')).default;   // perf: loaded on first PPTX import
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const num = p => Number(p.match(/slide(\d+)\.xml$/)[1]);
    const files = Object.keys(zip.files).filter(x => /^ppt\/slides\/slide\d+\.xml$/.test(x)).sort((a, b) => num(a) - num(b));
    for (const path of files) {
      const xml = await zip.file(path).async('string');
      const texts = [...new DOMParser().parseFromString(xml, 'application/xml').getElementsByTagName('a:t')].map(e => e.textContent);
      const n = num(path);
      sections.push({ ref: 'Slide ' + n, title: (texts[0] || 'Slide ' + n).slice(0, 75), level: 1, text: texts.join('\n') });
    }
  } else if (['png', 'jpg', 'jpeg', 'webp'].includes(ext)) {
    let text = '';
    try { text = await ocrImage(file, file.name); } catch (e) { throw Error(/cancel/i.test(e.message) ? 'Scanning stopped. The image was not imported.' : OCR_FAIL); }
    sections = splitSections(text).map(s => ({ ...s, ocr: true }));
  } else throw Error('Unsupported format. Use PDF, DOCX, PPTX, TXT, MD or a photo (JPG, PNG).');
  sections = sections.map(s => ({ ...s, text: s.text.trim() }));
  if (!sections.some(s => s.text || s.figures?.length)) throw Error(OCR_FAIL);
  if (ext === 'pdf' || ext === 'pptx') sections = sections.filter(s => s.text || s.figures?.length);
  const doc = { id: uuid(), name: file.name, created: Date.now(), sections };
  if (pages) doc.pages = pages;
  if (pdfBytes) { doc.figPages = figPages; Object.defineProperty(doc, 'bytes', { value: pdfBytes, enumerable: false }); }
  return doc;
}
