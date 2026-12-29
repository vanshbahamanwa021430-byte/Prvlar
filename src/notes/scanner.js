// Document scanning flow: uses native ML Kit Document Scanner on Android, or offline canvas enhancement + OCR fallback.
import { buildPdfFromJpegs, enhanceDocumentImageData } from './pdfgen.js';

export function base64ToBytes(b64) {
  const clean = String(b64 || '').replace(/^data:[^;]+;base64,/, '');
  if (!clean) return new Uint8Array();
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToBase64(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) {
    s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

async function processWebImageFile(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode selected image.'));
      el.src = url;
    });
    const maxDim = 1800;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 800) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 1100) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, width, height);
    const imgData = ctx.getImageData(0, 0, width, height);
    enhanceDocumentImageData(imgData);
    ctx.putImageData(imgData, 0, 0);

    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Could not encode scanned page.'))), 'image/jpeg', 0.88);
    });
    const jpegBytes = new Uint8Array(await blob.arrayBuffer());
    canvas.width = canvas.height = 0;
    return { jpegBytes, blob, width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function scanDocumentFlow({ nativePlugin, files, ocrFn } = {}) {
  const plugin = nativePlugin !== undefined
    ? nativePlugin
    : globalThis.Capacitor?.Plugins?.AtlasScanner;

  if (plugin && typeof plugin.scanDocument === 'function') {
    const res = await plugin.scanDocument();
    const rawPages = Array.isArray(res?.pages) ? res.pages : [];
    const pages = rawPages.map(p => ({
      jpegBytes: p.jpegBytes instanceof Uint8Array ? p.jpegBytes : base64ToBytes(p.base64),
      width: Math.max(1, Math.round(Number(p.width) || 600)),
      height: Math.max(1, Math.round(Number(p.height) || 800)),
      ocrText: String(p.ocrText || '').trim()
    }));
    const pdfBytes = res?.pdfBase64
      ? base64ToBytes(res.pdfBase64)
      : (pages.length ? buildPdfFromJpegs(pages) : new Uint8Array());
    const ocrText = String(res?.ocrText || pages.map(p => p.ocrText).filter(Boolean).join('\n\n')).trim();
    return { pages, pdfBytes, ocrText };
  }

  const fileList = Array.from(files || []);
  if (!fileList.length) return { pages: [], pdfBytes: new Uint8Array(), ocrText: '' };

  let runOcr = ocrFn;
  if (!runOcr) {
    try {
      const mod = await import('../study/ocr.js');
      runOcr = mod.ocrImage;
    } catch {
      runOcr = null;
    }
  }

  const pages = [];
  for (let i = 0; i < fileList.length; i++) {
    const file = fileList[i];
    const processed = await processWebImageFile(file);
    let ocrText = '';
    if (typeof runOcr === 'function') {
      try {
        ocrText = String((await runOcr(processed.blob, `Scan page ${i + 1}`)) || '').trim();
      } catch {
        ocrText = '';
      }
    }
    pages.push({
      jpegBytes: processed.jpegBytes,
      width: processed.width,
      height: processed.height,
      ocrText
    });
  }

  const pdfBytes = buildPdfFromJpegs(pages);
  const ocrText = pages.map(p => p.ocrText).filter(Boolean).join('\n\n');
  return { pages, pdfBytes, ocrText };
}
