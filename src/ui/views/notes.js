import { outline } from '../../study/documents.js';
import { ocrImage } from '../../study/ocr.js';
import { icon } from '../../core/icons.js';
import { uuid, isNative, platform } from '../../core/platform.js';
import { saveStudyNote, deleteStudyNote, getStudyNotes, saveBlob, getBlob, deleteBlob } from '../../core/storage.js';
import {
  SUBJECT_TAGS, PAPER_STYLES, createStudyNote, createTextBlock,
  createHandwritingBlock, createScannedDocBlock
} from '../../notes/model.js';
import { searchStudyNotes } from '../../notes/search.js';
import { mountHandwritingCanvases, INK_COLORS, HIGHLIGHTER_COLORS } from '../../notes/canvas.js';
import { recognizeHandwriting } from '../../notes/ink-ocr.js';
import { scanDocumentFlow, bytesToBase64 } from '../../notes/scanner.js';
import { buildPdfFromJpegs } from '../../notes/pdfgen.js';
import {
  state, ui, esc, current, docTitle, noteKey, backHead, seg, fmtDay, plural,
  render, toast
} from '../context.js';
import { zoomImage } from './study.js';

let unmountCanvases = null;
let saveNoteTimer = null;
const scanThumbUrls = new Map();
let activeCamStream = null;

function isMeteredConnection() {
  try {
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (!conn) return false;
    return !!(conn.saveData || conn.type === 'cellular');
  } catch {
    return false;
  }
}

export function clearScanThumbCache() {
  for (const url of scanThumbUrls.values()) {
    try { URL.revokeObjectURL(url); } catch { /* ignore */ }
  }
  scanThumbUrls.clear();
}

export function stopCameraStream() {
  if (activeCamStream) {
    try { activeCamStream.getTracks().forEach(t => t.stop()); } catch { /* ignore */ }
    activeCamStream = null;
  }
}

export function unmountStudyNotes() {
  if (unmountCanvases) {
    try { unmountCanvases(); } catch { /* ignore */ }
    unmountCanvases = null;
  }
}

export function getActiveNote() {
  if (!state.noteId) return null;
  return (state.studyNotes || []).find(n => n && n.id === state.noteId) || null;
}

export function scheduleSaveNote(note) {
  if (!note) return;
  note.updatedAt = Date.now();
  clearTimeout(saveNoteTimer);
  saveNoteTimer = setTimeout(() => {
    saveStudyNote(note).catch(() => {});
  }, 240);
}

export async function persistNoteNow(note) {
  if (!note) return;
  clearTimeout(saveNoteTimer);
  note.updatedAt = Date.now();
  await saveStudyNote(note);
  state.studyNotes = await getStudyNotes().catch(() => state.studyNotes);
}

export async function createNewStudyNote(kind = 'text') {
  const blocks = kind === 'handwriting'
    ? [createHandwritingBlock({ canvasHeight: 420, paper: 'ruled' })]
    : [createTextBlock('')];
  const note = createStudyNote({
    title: kind === 'handwriting' ? 'Handwritten Note' : 'Untitled Note',
    subjectTag: state.notesTag && state.notesTag !== 'All' ? state.notesTag : 'General',
    documentId: state.doc || '',
    blocks
  });
  await saveStudyNote(note);
  state.studyNotes = [note, ...(state.studyNotes || []).filter(n => n.id !== note.id)];
  state.notesTab = 'notes';
  state.noteId = note.id;
  render();
  if (kind === 'scan') await triggerScanNotes();
  return note;
}

export async function removeStudyNote(id) {
  const note = (state.studyNotes || []).find(n => n.id === id);
  if (!note || !confirm(`Delete “${note.title || 'Untitled Note'}”?`)) return;
  for (const b of note.blocks || []) {
    if (b?.type === 'scannedDoc') {
      if (b.pdfBlobId) await deleteBlob(b.pdfBlobId).catch(() => {});
      if (Array.isArray(b.pages)) {
        for (const p of b.pages) {
          if (p?.imgBlobId) {
            if (scanThumbUrls.has(p.imgBlobId)) {
              try { URL.revokeObjectURL(scanThumbUrls.get(p.imgBlobId)); } catch { /* ignore */ }
              scanThumbUrls.delete(p.imgBlobId);
            }
            await deleteBlob(p.imgBlobId).catch(() => {});
          }
        }
      }
    }
  }
  await deleteStudyNote(id);
  state.studyNotes = (state.studyNotes || []).filter(n => n.id !== id);
  if (state.noteId === id) state.noteId = null;
  toast('Note deleted.');
}

async function storeScanResult(res, targetNote, title = 'Scanned Document') {
  if (!res?.pages?.length) return null;
  const pageRefs = [];
  for (let i = 0; i < res.pages.length; i++) {
    const p = res.pages[i];
    const imgBlobId = `scan-img:${uuid()}`;
    await saveBlob(imgBlobId, p.jpegBytes);
    pageRefs.push({
      imgBlobId,
      width: p.width,
      height: p.height,
      ocrText: p.ocrText || ''
    });
  }
  let pdfBlobId = '';
  if (res.pdfBytes && res.pdfBytes.length) {
    pdfBlobId = `scan-pdf:${uuid()}`;
    await saveBlob(pdfBlobId, res.pdfBytes);
  }
  const block = createScannedDocBlock({
    title,
    pages: pageRefs,
    pdfBlobId,
    ocrText: res.ocrText
  });
  targetNote.blocks = [...(targetNote.blocks || []), block];
  await persistNoteNow(targetNote);
  return block;
}

export async function triggerScanNotes() {
  const plugin = globalThis.Capacitor?.Plugins?.AtlasScanner;
  if (plugin && typeof plugin.scanDocument === 'function') {
    let note = getActiveNote();
    state.busy = 'scan';
    render();
    try {
      const res = await scanDocumentFlow({ nativePlugin: plugin, ocrFn: ocrImage });
      if (!res?.pages?.length) return;
      if (!note) {
        note = createStudyNote({
          title: `Scanned Notes (${res.pages.length} ${res.pages.length === 1 ? 'page' : 'pages'})`,
          subjectTag: state.notesTag && state.notesTag !== 'All' ? state.notesTag : 'General',
          documentId: state.doc || '',
          blocks: []
        });
        state.studyNotes = [note, ...(state.studyNotes || [])];
        state.noteId = note.id;
      }
      await storeScanResult(res, note, `Scan · ${fmtDay(Date.now())}`);
      toast(`Added ${plural(res.pages.length, 'scanned page')}.`);
    } finally {
      state.busy = '';
      render();
    }
    return;
  }
  // Web / Windows / iOS browser fallback modal with photo picker + optional live camera capture.
  state.scanCamModal = { files: [], previews: [], error: '', streaming: false };
  render();
}

export async function startWebCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    if (state.scanCamModal) state.scanCamModal.error = 'Camera preview is unavailable here. Use Choose photos instead.';
    return render();
  }
  stopCameraStream();
  try {
    activeCamStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    if (state.scanCamModal) { state.scanCamModal.streaming = true; state.scanCamModal.error = ''; }
    render();
    const vid = document.getElementById('scan-cam-video');
    if (vid) { vid.srcObject = activeCamStream; await vid.play().catch(() => {}); }
  } catch (e) {
    if (state.scanCamModal) { state.scanCamModal.streaming = false; state.scanCamModal.error = e?.message || 'Camera permission denied. Choose photos instead.'; }
    render();
  }
}

export function captureWebCameraFrame() {
  const vid = document.getElementById('scan-cam-video');
  const m = state.scanCamModal;
  if (!vid || !m || !vid.videoWidth) return;
  const c = document.createElement('canvas');
  c.width = vid.videoWidth;
  c.height = vid.videoHeight;
  c.getContext('2d').drawImage(vid, 0, 0, c.width, c.height);
  c.toBlob(blob => {
    if (!blob) return;
    const f = new File([blob], `scan-${m.files.length + 1}.jpg`, { type: 'image/jpeg' });
    m.files.push(f);
    m.previews.push(URL.createObjectURL(blob));
    render();
    const v2 = document.getElementById('scan-cam-video');
    if (v2 && activeCamStream) { v2.srcObject = activeCamStream; v2.play().catch(() => {}); }
  }, 'image/jpeg', 0.9);
}

export function addScanModalFiles(fileList) {
  const m = state.scanCamModal;
  if (!m) return;
  for (const f of [...(fileList || [])]) {
    if (m.files.length >= 25) { toast('Up to 25 pages per scan.', 'warn'); break; }
    m.files.push(f);
    m.previews.push(URL.createObjectURL(f));
  }
  render();
}

export function closeScanCamModal() {
  stopCameraStream();
  const m = state.scanCamModal;
  if (m?.previews) {
    for (const u of m.previews) { try { URL.revokeObjectURL(u); } catch { /* ignore */ } }
  }
  state.scanCamModal = null;
  render();
}

export async function processScanCamModal() {
  const m = state.scanCamModal;
  if (!m || !m.files.length) return;
  const files = [...m.files];
  closeScanCamModal();
  state.busy = 'scan';
  render();
  try {
    const res = await scanDocumentFlow({ files, ocrFn: ocrImage });
    let note = getActiveNote();
    if (!note) {
      note = createStudyNote({
        title: `Scanned Notes (${res.pages.length} ${res.pages.length === 1 ? 'page' : 'pages'})`,
        subjectTag: state.notesTag && state.notesTag !== 'All' ? state.notesTag : 'General',
        documentId: state.doc || '',
        blocks: []
      });
      state.studyNotes = [note, ...(state.studyNotes || [])];
      state.noteId = note.id;
    }
    await storeScanResult(res, note, `Scan · ${fmtDay(Date.now())}`);
    toast(`Scanned ${plural(res.pages.length, 'page')} and ran text recognition.`);
  } finally {
    state.busy = '';
    render();
  }
}

export async function exportScannedPdf(noteId, blockId) {
  const note = (state.studyNotes || []).find(n => n.id === noteId);
  const block = note?.blocks?.find(b => b.id === blockId && b.type === 'scannedDoc');
  if (!block) return;
  let pdfBytes = null;
  if (block.pdfBlobId) {
    const raw = await getBlob(block.pdfBlobId).catch(() => null);
    if (raw instanceof Uint8Array) pdfBytes = raw;
    else if (raw instanceof ArrayBuffer) pdfBytes = new Uint8Array(raw);
  }
  if (!pdfBytes?.length && Array.isArray(block.pages) && block.pages.length) {
    const pages = [];
    for (const p of block.pages) {
      const b = await getBlob(p.imgBlobId).catch(() => null);
      if (b) pages.push({ jpegBytes: b instanceof Uint8Array ? b : new Uint8Array(b), width: p.width, height: p.height });
    }
    if (pages.length) pdfBytes = buildPdfFromJpegs(pages);
  }
  if (!pdfBytes?.length) throw Error('No PDF pages found for this scan.');

  const safeName = String(block.title || note.title || 'scanned-notes').replace(/[^\w\- ]+/g, '').trim().slice(0, 60) + '.pdf';
  if (isNative() && platform() === 'android') {
    try {
      const { Filesystem, Directory } = await import('@capacitor/filesystem');
      const { Share } = await import('@capacitor/share');
      const path = safeName;
      await Filesystem.writeFile({ path, data: bytesToBase64(pdfBytes), directory: Directory.Cache });
      const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache });
      await Share.share({ title: block.title || 'Scanned PDF', url: uri });
      return;
    } catch { /* fall through to browser download */ }
  }
  const blob = new Blob([pdfBytes], { type: 'application/pdf' });
  const file = new File([blob], safeName, { type: 'application/pdf' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ title: block.title || 'Scanned PDF', files: [file] }); return; } catch { /* cancelled or unavailable */ }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast(`Exported ${safeName}.`);
}

export async function removeNoteBlock(blockId) {
  const note = getActiveNote();
  if (!note) return;
  const target = (note.blocks || []).find(b => b.id === blockId);
  if (!target) return;
  if (target.type === 'scannedDoc') {
    if (target.pdfBlobId) await deleteBlob(target.pdfBlobId).catch(() => {});
    for (const p of target.pages || []) {
      if (p?.imgBlobId) {
        if (scanThumbUrls.has(p.imgBlobId)) {
          try { URL.revokeObjectURL(scanThumbUrls.get(p.imgBlobId)); } catch { /* ignore */ }
          scanThumbUrls.delete(p.imgBlobId);
        }
        await deleteBlob(p.imgBlobId).catch(() => {});
      }
    }
  }
  note.blocks = (note.blocks || []).filter(b => b.id !== blockId);
  await persistNoteNow(note);
  render();
}

export async function moveNoteBlock(blockId, delta) {
  const note = getActiveNote();
  if (!note) return;
  const list = note.blocks || [];
  const i = list.findIndex(b => b.id === blockId);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  await persistNoteNow(note);
  render();
}

async function hydrateScanThumbs(rootEl) {
  const slots = [...rootEl.querySelectorAll('[data-scan-img]')];
  for (const el of slots) {
    const blobId = el.getAttribute('data-scan-img');
    if (!blobId) continue;
    let url = scanThumbUrls.get(blobId);
    if (!url) {
      const raw = await getBlob(blobId).catch(() => null);
      if (!raw) continue;
      const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
      url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
      scanThumbUrls.set(blobId, url);
    }
    if (!el.isConnected) continue;
    const label = el.getAttribute('data-scan-label') || 'Scanned page';
    el.outerHTML = `<button type="button" class="scan-thumb-btn" data-scan-zoom="${esc(url)}" aria-label="Zoom ${esc(label)}"><img class="scan-page-thumb" src="${esc(url)}" alt="${esc(label)}" loading="lazy"></button>`;
  }
}

export function mountStudyNotes(rootEl) {
  unmountStudyNotes();
  if (!rootEl) return;
  if (state.noteId && getActiveNote()) {
    unmountCanvases = mountHandwritingCanvases(rootEl, {
      getNote: () => getActiveNote(),
      onCommit: (blockId, patch) => {
        const note = getActiveNote();
        const block = note?.blocks?.find(b => b.id === blockId && b.type === 'handwriting');
        if (!block) return;
        Object.assign(block, patch);
        scheduleSaveNote(note);
      },
      onConvertText: async (blockId, strokes, { auto = false } = {}) => {
        const note = getActiveNote();
        const block = note?.blocks?.find(b => b.id === blockId && b.type === 'handwriting');
        if (!block || !Array.isArray(strokes) || !strokes.length) return;
        // Avoid silent cellular model downloads during background auto-OCR.
        if (auto) {
          if (isMeteredConnection()) return;
          const plugin = globalThis.Capacitor?.Plugins?.AtlasScanner;
          if (!plugin || typeof plugin.recognizeInk !== 'function') return;
        }
        const ocrEl = rootEl.querySelector(`[data-hw-ocr="${CSS.escape(blockId)}"]`);
        if (!auto && ocrEl) ocrEl.textContent = 'Converting handwriting to text…';
        const text = await recognizeHandwriting(strokes, {
          ocrFallback: auto ? undefined : async () => {
            const hwEl = rootEl.querySelector(`[data-hw-block="${CSS.escape(blockId)}"]`);
            const dry = hwEl?.querySelector('[data-hw-dry]');
            if (!dry) return '';
            const blob = await new Promise(res => dry.toBlob(res, 'image/png'));
            return blob ? ocrImage(blob, 'Handwriting') : '';
          }
        });
        if (text) {
          block.recognizedText = text;
          scheduleSaveNote(note);
          if (ocrEl) ocrEl.textContent = text;
          else render();
        } else if (!auto) {
          if (ocrEl) ocrEl.textContent = 'No text recognized yet. Try writing a little larger and tap Convert to Text again.';
        }
      }
    });
    hydrateScanThumbs(rootEl).catch(() => {});
  }
  const vid = document.getElementById('scan-cam-video');
  if (vid && activeCamStream && !vid.srcObject) {
    vid.srcObject = activeCamStream;
    vid.play().catch(() => {});
  }
}

export function scanTextModalHTML() {
  const m = state.scanTextModal;
  if (!m) return '';
  return `<div class="sheet-backdrop" data-action="scanTextClose"></div><section class="sheet" role="dialog" aria-modal="true" aria-labelledby="scantxt-h">
<div class="sheet-head"><h2 class="h2" id="scantxt-h">${icon('file', 20)}${esc(m.title || 'Extracted text')}</h2><button class="icon-btn" data-action="scanTextClose" aria-label="Close">${icon('x', 20)}</button></div>
<pre class="scan-text-pre">${esc(m.text || 'No text was extracted from this scan.')}</pre>
<div class="row"><button class="btn primary sm" data-action="scanTextCopy">${icon('copy', 16)}Copy text</button><button class="btn outline sm" data-action="scanTextClose">Close</button></div></section>`;
}

export function scanCamModalHTML() {
  const m = state.scanCamModal;
  if (!m) return '';
  return `<div class="sheet-backdrop" data-action="scanCamClose"></div><section class="sheet" role="dialog" aria-modal="true" aria-labelledby="scancam-h">
<div class="sheet-head"><h2 class="h2" id="scancam-h">${icon('camera', 20)}Scan Notes</h2><button class="icon-btn" data-action="scanCamClose" aria-label="Close">${icon('x', 20)}</button></div>
<p class="fine">Take photos of your notebook pages or choose images from your device. Pages are enhanced, combined into a PDF, and OCR runs locally.</p>
${m.streaming ? `<video id="scan-cam-video" class="scan-cam-video" playsinline muted autoplay></video><div class="row"><button class="btn primary sm" data-action="scanCamCapture">${icon('camera', 16)}Capture page</button><button class="btn outline sm" data-action="scanCamStop">Stop camera</button></div>` : ''}
${m.error ? `<p class="status warn" role="status">${esc(m.error)}</p>` : ''}
<div class="scan-acts">
${!m.streaming ? `<button class="btn outline sm" data-action="scanCamStart">${icon('camera', 16)}Use camera</button>` : ''}
<label class="btn outline sm file-btn">${icon('upload', 16)}<span>Choose photos</span><input type="file" data-scanfiles accept="image/*" multiple capture="environment" hidden></label>
</div>
${m.previews.length ? `<div class="scan-pages">${m.previews.map((u, i) => `<div class="scan-thumb-wrap"><img class="scan-page-thumb" src="${esc(u)}" alt="Captured page ${i + 1}"><span>Page ${i + 1}</span></div>`).join('')}</div>` : ''}
<div class="row"><button class="btn primary" data-action="scanCamSave"${m.files.length ? '' : ' disabled'}>${icon('check', 17)}Save ${m.files.length ? plural(m.files.length, 'page') : 'scan'}</button><button class="btn outline" data-action="scanCamClose">Cancel</button></div></section>`;
}

function handwritingToolbarHTML(block) {
  const swatches = INK_COLORS.map((c, i) => `<button type="button" class="hw-swatch${i === 0 ? ' is-active' : ''}" data-hw-color="${c}" style="background:${c}" aria-label="Ink color ${c}"></button>`).join('');
  const hiSwatches = HIGHLIGHTER_COLORS.map(c => `<button type="button" class="hw-swatch" data-hw-color="${c}" style="background:${c}" aria-label="Highlighter color ${c}"></button>`).join('');
  return `<div class="hw-toolbar" role="toolbar" aria-label="Handwriting tools">
<button type="button" class="hw-btn is-active" data-hw-tool="pen">Pen</button>
<button type="button" class="hw-btn" data-hw-tool="highlighter">Highlight</button>
<button type="button" class="hw-btn" data-hw-tool="stroke-eraser">Stroke Erase</button>
<button type="button" class="hw-btn" data-hw-tool="pixel-eraser">Pixel Erase</button>
<span class="hw-colors" aria-label="Colors">${swatches}${hiSwatches}</span>
<span class="hw-widths" aria-label="Width">
<button type="button" class="hw-btn" data-hw-width="2.5">S</button>
<button type="button" class="hw-btn is-active" data-hw-width="4.5">M</button>
<button type="button" class="hw-btn" data-hw-width="9">L</button>
</span>
<button type="button" class="hw-btn" data-hw-action="finger" aria-pressed="false" title="Allow finger drawing">Finger</button>
${PAPER_STYLES.map(p => `<button type="button" class="hw-btn${block.paper === p ? ' is-active' : ''}" data-hw-paper="${p}">${p[0].toUpperCase() + p.slice(1)}</button>`).join('')}
<button type="button" class="hw-btn" data-hw-action="undo" disabled>Undo</button>
<button type="button" class="hw-btn" data-hw-action="redo" disabled>Redo</button>
<button type="button" class="hw-btn" data-hw-action="clear">Clear</button>
<button type="button" class="hw-btn" data-hw-action="convert">${icon('sparkles', 13)} Convert to Text</button>
</div>`;
}

function renderBlockHTML(block, idx, total, noteId) {
  const header = `<div class="note-block-bar"><span>${block.type === 'text' ? 'Text' : block.type === 'handwriting' ? 'Handwriting' : 'Scanned Document'}</span>
<div class="note-block-acts">
${idx > 0 ? `<button type="button" class="icon-btn sm" data-noteblock-up="${esc(block.id)}" aria-label="Move block up">↑</button>` : ''}
${idx < total - 1 ? `<button type="button" class="icon-btn sm" data-noteblock-down="${esc(block.id)}" aria-label="Move block down">↓</button>` : ''}
<button type="button" class="icon-btn sm" data-noteblock-del="${esc(block.id)}" aria-label="Delete block">${icon('trash', 15)}</button>
</div></div>`;

  if (block.type === 'text') {
    return `<div class="note-block-wrap note-text-block">${header}<textarea class="input notes-area" data-noteblock-text="${esc(block.id)}" placeholder="Start typing your notes…">${esc(block.content || '')}</textarea></div>`;
  }
  if (block.type === 'handwriting') {
    return `<div class="note-block-wrap">${header}<section class="hw-block" data-hw-block="${esc(block.id)}">
${handwritingToolbarHTML(block)}
<div class="hw-stage" data-hw-stage data-paper="${esc(block.paper || 'ruled')}" style="height:${Math.max(180, Number(block.canvasHeight) || 360)}px">
<canvas class="hw-canvas hw-canvas-dry" data-hw-dry></canvas>
<canvas class="hw-canvas hw-canvas-wet" data-hw-wet data-tool="pen"></canvas>
</div>
<div class="hw-resize-handle" data-hw-resize role="separator" aria-label="Resize handwriting area"></div>
<div class="hw-ocr-head"><span>Recognized text</span><button type="button" class="link-btn sm" data-hw-copy-text="${esc(block.id)}">Insert as text block</button></div>
<div class="hw-ocr-output" data-hw-ocr="${esc(block.id)}">${esc(block.recognizedText || 'Write above and tap Convert to Text for searchable handwriting.')}</div>
</section></div>`;
  }
  const pages = Array.isArray(block.pages) ? block.pages : [];
  return `<div class="note-block-wrap">${header}<section class="scan-block">
<div class="scan-head"><div><b>${esc(block.title || 'Scanned Document')}</b> <span class="fine">${plural(pages.length, 'page')}</span></div>
<div class="scan-acts">
<button type="button" class="btn outline sm" data-scan-viewtext="${esc(block.id)}">${icon('file', 14)}View Extracted Text</button>
<button type="button" class="btn outline sm" data-scan-export="${esc(noteId)}:${esc(block.id)}">${icon('download', 14)}Share / Export PDF</button>
</div></div>
<div class="scan-pages">${pages.map((p, i) => {
    const cached = scanThumbUrls.get(p.imgBlobId);
    const label = `Page ${i + 1}`;
    const thumb = cached
      ? `<button type="button" class="scan-thumb-btn" data-scan-zoom="${esc(cached)}" aria-label="Zoom ${label}"><img class="scan-page-thumb" src="${esc(cached)}" alt="${label}" loading="lazy"></button>`
      : `<div class="scan-thumb-placeholder" data-scan-img="${esc(p.imgBlobId)}" data-scan-label="${label}">${label}</div>`;
    return `<div class="scan-thumb-wrap">${thumb}<span>${label}</span></div>`;
  }).join('')}</div>
${block.ocrText ? `<div class="scan-ocr-text">${esc(block.ocrText.slice(0, 600))}${block.ocrText.length > 600 ? '…' : ''}</div>` : ''}
</section></div>`;
}

function viewNoteEditor(note) {
  const blocks = Array.isArray(note.blocks) ? note.blocks : [];
  return `${backHead('Study Notes', `<button class="icon-btn soft" data-action="noteBackToList" aria-label="All notes" title="All notes">${icon('outline', 19)}</button><button class="icon-btn soft" data-action="noteDeleteCur" aria-label="Delete note" title="Delete note">${icon('trash', 19)}</button>`)}
<div class="view narrow notes-shell">
<section class="note-editor">
<div class="note-editor-bar">
<button type="button" class="btn outline sm" data-action="noteBackToList">${icon('chevL', 16)}All notes</button>
<div class="note-editor-meta">
<label class="sr-only" for="note-tag">Subject tag</label>
<select class="input select" id="note-tag">${SUBJECT_TAGS.map(t => `<option value="${esc(t)}"${note.subjectTag === t ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>
<button type="button" class="btn outline sm${note.pinned ? ' is-on' : ''}" data-action="noteTogglePin" aria-pressed="${!!note.pinned}">${icon('bookmark', 15)}${note.pinned ? 'Pinned' : 'Pin'}</button>
</div>
</div>
<input type="text" class="note-title-input" id="note-title" value="${esc(note.title || '')}" placeholder="Note title…" maxlength="160" aria-label="Note title">
${blocks.map((b, i) => renderBlockHTML(b, i, blocks.length, note.id)).join('')}
<div class="note-insert-bar">
<button type="button" class="btn outline sm" data-action="noteAddText">${icon('plus', 15)}Text block</button>
<button type="button" class="btn outline sm" data-action="noteAddHw">${icon('pencil', 15)}Handwriting</button>
<button type="button" class="btn outline sm" data-action="noteScan"${state.busy === 'scan' ? ' disabled' : ''}>${state.busy === 'scan' ? '<span class="spin"></span>Scanning…' : icon('camera', 15) + 'Scan pages'}</button>
</div>
</section>
</div>`;
}

function legacySectionNotesHTML() {
  const groups = state.docs.map(d => ({
    d,
    items: [{ id: 'root', title: 'Notes about the whole document' }, ...outline(d).filter(n => n.id !== 'root')]
      .filter(n => (state.notes[noteKey(n.id, d.id)] || '').trim())
  })).filter(g => g.items.length);
  return groups.length
    ? groups.map(g => `<h2 class="section-h">${esc(docTitle(g.d))}</h2><ul class="results-list">${g.items.map(n => `<li><button class="result-row" data-docnode="${esc(g.d.id)}:${esc(n.id)}" data-tab="notes"><span class="result-title">${esc(n.title)}</span><span class="result-snip">${esc(String(state.notes[noteKey(n.id, g.d.id)]).slice(0, 240))}</span></button></li>`).join('')}</ul>`).join('')
    : `<div class="empty card">${icon('sticky', 34)}<h2>No section notes yet</h2><p>Open a document section and write in its Notes tab. Your notes save as you type.</p>${current() ? `<button class="btn primary" data-view="study">${icon('map', 18)}Open the study map</button>` : ''}</div>`;
}

export function viewNotes() {
  const active = state.noteId ? getActiveNote() : null;
  if (active) return viewNoteEditor(active);
  const tab = state.notesTab || 'notes';
  const tags = ['All', ...SUBJECT_TAGS];
  const results = searchStudyNotes(state.studyNotes || [], state.notesQ || '', state.notesTag || 'All');
  const noteCards = results.length
    ? `<div class="notes-grid">${results.map(({ note, matches }) => {
      const firstText = (note.blocks || []).find(b => b.type === 'text' && b.content)?.content
        || (note.blocks || []).find(b => b.type === 'handwriting' && b.recognizedText)?.recognizedText
        || (note.blocks || []).find(b => b.type === 'scannedDoc' && b.ocrText)?.ocrText || '';
      const hwCount = (note.blocks || []).filter(b => b.type === 'handwriting').length;
      const scanCount = (note.blocks || []).filter(b => b.type === 'scannedDoc').length;
      const badges = matches.length
        ? matches.slice(0, 3).map(m => `<span class="note-match-badge">${esc(m.source)}</span>`).join('')
        : `${hwCount ? `<span class="note-match-badge">${plural(hwCount, 'ink')}</span>` : ''}${scanCount ? `<span class="note-match-badge">${plural(scanCount, 'scan')}</span>` : ''}`;
      const snippet = matches[0]?.snippet || String(firstText).slice(0, 120) || 'Empty note';
      return `<article class="note-card${note.pinned ? ' is-pinned' : ''}" data-note-open="${esc(note.id)}" role="button" tabindex="0">
<div class="note-card-head"><h3 class="note-card-title">${esc(note.title || 'Untitled Note')}</h3>
<div class="note-card-acts"><button type="button" class="icon-btn sm" data-note-del="${esc(note.id)}" aria-label="Delete ${esc(note.title)}">${icon('trash', 15)}</button></div></div>
<div class="note-card-meta"><span class="chip">${esc(note.subjectTag || 'General')}</span><span>${esc(fmtDay(note.updatedAt || note.createdAt))}</span></div>
${badges ? `<div class="note-card-badges">${badges}</div>` : ''}
<p class="note-card-snippet">${esc(snippet)}</p></article>`;
    }).join('')}</div>`
    : `<div class="empty card">${icon('sticky', 34)}<h2>${state.notesQ ? 'No matching notes' : 'No Study Notes yet'}</h2><p>${state.notesQ ? 'Try a different search word or subject filter.' : 'Combine typed notes, pressure-sensitive handwriting, and scanned pages in one searchable notebook.'}</p>
<div class="notes-empty-acts"><button class="btn primary sm" data-action="noteNew">${icon('plus', 16)}New Note</button><button class="btn outline sm" data-action="noteNewHw">${icon('pencil', 16)}Handwritten Note</button><button class="btn outline sm" data-action="noteScan">${icon('camera', 16)}Scan Notes</button></div></div>`;

  const body = tab === 'section'
    ? legacySectionNotesHTML()
    : `<div class="notes-header">
<label class="notes-search-bar">${icon('search', 18)}<input type="search" id="notes-q" value="${esc(state.notesQ || '')}" placeholder="Search titles, tags, text, handwriting & scans…" autocomplete="off"></label>
<div class="notes-create-row">
<button type="button" class="btn primary sm" data-action="noteNew">${icon('plus', 16)}New Note</button>
<button type="button" class="btn outline sm" data-action="noteNewHw">${icon('pencil', 16)}Handwritten Note</button>
<button type="button" class="btn outline sm" data-action="noteScan"${state.busy === 'scan' ? ' disabled' : ''}>${state.busy === 'scan' ? '<span class="spin"></span>Scanning…' : icon('camera', 16) + 'Scan Notes'}</button>
</div></div>
<div class="notes-filter-row" role="group" aria-label="Filter by subject">${tags.map(t => `<button type="button" class="notes-tag-chip${(state.notesTag || 'All') === t ? ' is-active' : ''}" data-note-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div>
${noteCards}`;

  return `${backHead('Notes')}<div class="view narrow notes-shell">
${seg('ntab', tab, [['notes', 'Study Notes', 'sticky'], ['section', 'Section Notes', 'read']])}
${body}</div>`;
}

export function openScanZoom(url) {
  if (url) zoomImage(url);
}

ui.mountStudyNotes = mountStudyNotes;
ui.unmountStudyNotes = () => { unmountStudyNotes(); };
