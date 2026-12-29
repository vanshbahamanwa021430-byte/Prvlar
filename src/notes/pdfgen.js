// Pure-JS multi-page %PDF-1.4 DCTDecode builder and document photo contrast/shadow enhancer.

const encoder = new TextEncoder();

function concatBytes(chunks) {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

export function buildPdfFromJpegs(pages) {
  const list = Array.isArray(pages) ? pages.filter(p => p && p.jpegBytes && p.jpegBytes.length) : [];
  if (!list.length) throw new Error('Cannot build PDF without at least one JPEG page.');

  // Object layout:
  // 1 = Catalog, 2 = Pages
  // For each page i (0..n-1):
  //   pageObjId    = 3 + i * 3
  //   contentObjId = 4 + i * 3
  //   imageObjId   = 5 + i * 3
  const chunks = [];
  let offset = 0;
  const push = bytes => {
    chunks.push(bytes);
    offset += bytes.length;
  };
  const pushStr = s => push(encoder.encode(s));

  pushStr('%PDF-1.4\n');
  push(new Uint8Array([0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));

  const offsets = [0]; // index 0 = free object 0
  const startObj = id => {
    offsets[id] = offset;
    pushStr(`${id} 0 obj\n`);
  };
  const endObj = () => pushStr('\nendobj\n');

  const pageIds = list.map((_, i) => 3 + i * 3);
  startObj(1);
  pushStr('<< /Type /Catalog /Pages 2 0 R >>');
  endObj();

  startObj(2);
  pushStr(`<< /Type /Pages /Count ${list.length} /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] >>`);
  endObj();

  for (let i = 0; i < list.length; i++) {
    const page = list[i];
    const jpeg = page.jpegBytes instanceof Uint8Array ? page.jpegBytes : new Uint8Array(page.jpegBytes);
    const imgW = Math.max(1, Math.round(Number(page.width) || 600));
    const imgH = Math.max(1, Math.round(Number(page.height) || 800));
    // Fit page inside standard A4 width (595pt) preserving aspect ratio
    const pdfW = 595;
    const pdfH = Math.max(1, Math.round((pdfW * imgH) / imgW * 100) / 100);

    const pageObjId = 3 + i * 3;
    const contentObjId = 4 + i * 3;
    const imageObjId = 5 + i * 3;
    const imgName = `Im${i}`;

    const contentStream = `q\n${pdfW} 0 0 ${pdfH} 0 0 cm\n/${imgName} Do\nQ\n`;
    const contentBytes = encoder.encode(contentStream);

    startObj(pageObjId);
    pushStr(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pdfW} ${pdfH}] ` +
      `/Resources << /XObject << /${imgName} ${imageObjId} 0 R >> >> ` +
      `/Contents ${contentObjId} 0 R >>`
    );
    endObj();

    startObj(contentObjId);
    pushStr(`<< /Length ${contentBytes.length} >>\nstream\n`);
    push(contentBytes);
    pushStr('\nendstream');
    endObj();

    startObj(imageObjId);
    pushStr(
      `<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`
    );
    push(jpeg);
    pushStr('\nendstream');
    endObj();
  }

  const xrefStart = offset;
  const totalObjects = offsets.length;
  pushStr(`xref\n0 ${totalObjects}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i < totalObjects; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${totalObjects} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`);

  return concatBytes(chunks);
}

export function enhanceDocumentImageData(imgData) {
  if (!imgData || !imgData.data || !imgData.width || !imgData.height) return;
  const { data, width, height } = imgData;
  const n = width * height;
  if (n <= 0) return;

  // Estimate local illumination on a coarse grid to lift shadows without washing out faint ink.
  const useGrid = width >= 32 && height >= 32;
  const gridCols = useGrid ? 8 : 1;
  const gridRows = useGrid ? 8 : 1;
  const cellW = width / gridCols;
  const cellH = height / gridRows;
  const cellMax = new Float32Array(gridCols * gridRows);

  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const lum = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
    const x = i % width;
    const y = (i - x) / width;
    const gx = Math.min(gridCols - 1, Math.floor(x / cellW));
    const gy = Math.min(gridRows - 1, Math.floor(y / cellH));
    const gi = gy * gridCols + gx;
    if (lum > cellMax[gi]) cellMax[gi] = lum;
  }

  for (let i = 0; i < cellMax.length; i++) {
    if (cellMax[i] < 120) cellMax[i] = 200;
  }

  // Soft adaptive contrast S-curve after illumination normalization:
  // pushes paper background (>0.78) cleanly toward 255 and darkens ink (<0.42) toward 0.
  const blackPoint = 0.28;
  const whitePoint = 0.88;
  const span = whitePoint - blackPoint;

  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const x = i % width;
    const y = (i - x) / width;
    let bg;
    if (!useGrid) {
      bg = cellMax[0] || 220;
    } else {
      const u = Math.max(0, Math.min(gridCols - 1, (x + 0.5) / cellW - 0.5));
      const v = Math.max(0, Math.min(gridRows - 1, (y + 0.5) / cellH - 0.5));
      const x0 = Math.floor(u);
      const y0 = Math.floor(v);
      const x1 = Math.min(gridCols - 1, x0 + 1);
      const y1 = Math.min(gridRows - 1, y0 + 1);
      const tx = u - x0;
      const ty = v - y0;
      const c00 = cellMax[y0 * gridCols + x0];
      const c10 = cellMax[y0 * gridCols + x1];
      const c01 = cellMax[y1 * gridCols + x0];
      const c11 = cellMax[y1 * gridCols + x1];
      const top = c00 + (c10 - c00) * tx;
      const bot = c01 + (c11 - c01) * tx;
      bg = top + (bot - top) * ty || 220;
    }
    const gain = Math.min(1.65, 255 / bg);

    for (let c = 0; c < 3; c++) {
      let v = (data[o + c] * gain) / 255;
      v = (v - blackPoint) / span;
      if (v <= 0) v = 0;
      else if (v >= 1) v = 1;
      else v = v * v * (3 - 2 * v); // smoothstep for crisp ink & clean paper
      data[o + c] = Math.round(v * 255);
    }
  }
}
