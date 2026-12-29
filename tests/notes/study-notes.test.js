import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };

const { createStudyNote, createTextBlock, createHandwritingBlock, createScannedDocBlock, normalizeStudyNote, SUBJECT_TAGS } = await import('../../src/notes/model.js');
const { strokeOutlinePoints, svgPathFromOutline, hitTestStroke, eraseIntersectingStrokes } = await import('../../src/notes/freehand.js');
const { buildPdfFromJpegs, enhanceDocumentImageData } = await import('../../src/notes/pdfgen.js');
const { searchStudyNotes } = await import('../../src/notes/search.js');
const { recognizeHandwriting } = await import('../../src/notes/ink-ocr.js');
const { scanDocumentFlow } = await import('../../src/notes/scanner.js');
const { db, saveStudyNote, getStudyNotes, deleteStudyNote, saveBlob, getBlob, exportAll, importAll } = await import('../../src/core/storage.js');

test('StudyNote persists in Dexie v7, exports in backup, and searches across title, text, handwriting OCR, and scan OCR', async () => {
  const hw = createHandwritingBlock({ paper: 'grid' });
  hw.strokes.push({ id: 's1', color: '#111827', strokeWidth: 4.5, toolType: 'pen', hasPressure: true, points: [[10, 10, 0.4], [40, 25, 0.8], [80, 30, 0.5]] });
  hw.recognizedText = 'Laplace transform of sin(wt)';
  const sc = createScannedDocBlock({ title: 'Lab Sheet 1', pages: [{ id: 'p1', imgBlobId: 'scan-img:p1', width: 800, height: 1100, ocrText: 'Young modulus steel specimen 200 GPa' }], pdfBlobId: 'scan-pdf:1' });
  const note = createStudyNote({
    title: 'Unit 2 Revision',
    subjectTag: 'Engineering Maths',
    blocks: [createTextBlock(' Eigenvalues and eigenvectors summary '), hw, sc]
  });

  await saveBlob('scan-img:p1', new Uint8Array([1, 2, 3]));
  await saveBlob('scan-pdf:1', new Uint8Array([4, 5, 6]));
  await saveStudyNote(note);
  assert.equal((await getStudyNotes()).length, 1);
  assert.equal((await exportAll()).studynotes.length, 1);

  assert.equal(searchStudyNotes([note], 'Laplace')[0].matches[0].source, 'handwriting');
  assert.equal(searchStudyNotes([note], '200 GPa')[0].matches[0].source, 'scan');
  assert.equal(searchStudyNotes([note], 'Eigenvalues')[0].matches[0].source, 'text');
  assert.equal(searchStudyNotes([note], 'Unit 2')[0].matches[0].source, 'title');
  assert.equal(searchStudyNotes([note], 'Engineering Maths')[0].matches[0].source, 'tag');
  assert.equal(searchStudyNotes([note], 'Laplace', 'Physics').length, 0);

  await deleteStudyNote(note.id);
  assert.equal((await getStudyNotes()).length, 0);
  assert.equal(await getBlob('scan-img:p1'), undefined);
  assert.equal(await getBlob('scan-pdf:1'), undefined);
  assert.ok(await db.tombs.get(`studynotes:${note.id}`));
});

test('normalizeStudyNote sanitizes defaults and importAll restores studynotes', async () => {
  assert.ok(SUBJECT_TAGS.includes('Engineering Maths'));
  assert.ok(SUBJECT_TAGS.includes('General'));
  const norm = normalizeStudyNote({ title: '  Draft  ', subjectTag: 'Unknown', blocks: [{ type: 'text', content: 'Hello' }, { type: 'handwriting', paper: 'invalid', strokes: [] }] });
  assert.equal(norm.title, 'Draft');
  assert.equal(norm.subjectTag, 'General');
  assert.equal(norm.blocks.length, 2);
  assert.equal(norm.blocks[1].paper, 'ruled');

  await importAll({ format: 'prvlar-backup', version: 3, documents: [], studynotes: [norm] });
  const list = await getStudyNotes();
  assert.ok(list.some(n => n.id === norm.id));
  await deleteStudyNote(norm.id);
});

test('perfect-freehand generates smooth variable-width vector path and Stroke Eraser handles 1-point tap dots cleanly', () => {
  const stroke = { id: 'st1', color: '#1D4ED8', strokeWidth: 4.5, toolType: 'pen', hasPressure: true, points: [[0, 0, 0.3], [20, 10, 0.7], [50, 15, 0.9]] };
  const outline = strokeOutlinePoints(stroke);
  assert.ok(outline.length > 6);
  assert.match(svgPathFromOutline(outline), /^M /);

  const dotStroke = { id: 'dot1', color: '#111827', strokeWidth: 4.5, toolType: 'pen', points: [[100, 100, 0.5]] };
  assert.equal(hitTestStroke(dotStroke, 102, 101, 8), true);
  assert.equal(hitTestStroke(dotStroke, 200, 200, 8), false);
  const erased = eraseIntersectingStrokes([stroke, dotStroke], [[100, 100], [103, 103]], 10);
  assert.equal(erased.removed, 1);
  assert.deepEqual(erased.strokes.map(s => s.id), ['st1']);
});

test('buildPdfFromJpegs outputs valid multi-page %PDF-1.4 binary and enhanceDocumentImageData boosts paper contrast', () => {
  const fakeJpeg = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0xFF, 0xD9]);
  const pdf = buildPdfFromJpegs([{ jpegBytes: fakeJpeg, width: 600, height: 800 }, { jpegBytes: fakeJpeg, width: 600, height: 800 }]);
  const txt = new TextDecoder('latin1').decode(pdf);
  assert.match(txt, /^%PDF-1\.4/);
  assert.match(txt, /\/Count 2/);
  assert.match(txt, /\/DCTDecode/);

  const buf = new Uint8ClampedArray([210, 208, 205, 255, 45, 45, 48, 255]);
  enhanceDocumentImageData({ data: buf, width: 2, height: 1 });
  assert.ok(buf[0] > 235 && buf[4] < 35, 'paper background whitened and ink darkened');
});

test('recognizeHandwriting and scanDocumentFlow support native plugin and fallback paths', async () => {
  const strokes = [{ id: 's1', color: '#111827', strokeWidth: 3, toolType: 'pen', points: [[10, 10, 0.5, 100], [40, 20, 0.5, 120]] }];
  const nativeText = await recognizeHandwriting(strokes, {
    nativePlugin: { recognizeInk: async () => ({ text: 'Euler formula' }) }
  });
  assert.equal(nativeText, 'Euler formula');

  const fallbackText = await recognizeHandwriting(strokes, {
    nativePlugin: { recognizeInk: async () => { throw new Error('unavailable'); } },
    ocrFallback: async () => 'Fallback OCR text'
  });
  assert.equal(fallbackText, 'Fallback OCR text');

  const fakeJpeg = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0xFF, 0xD9]);
  const b64 = Buffer.from(fakeJpeg).toString('base64');
  const scanRes = await scanDocumentFlow({
    nativePlugin: {
      scanDocument: async () => ({
        pages: [{ base64: b64, width: 400, height: 600, ocrText: 'Page 1 notes' }],
        pdfBase64: '',
        ocrText: 'Page 1 notes'
      })
    }
  });
  assert.equal(scanRes.pages.length, 1);
  assert.equal(scanRes.ocrText, 'Page 1 notes');
  assert.match(new TextDecoder('latin1').decode(scanRes.pdfBytes), /^%PDF-1\.4/);
});

test('eraseIntersectingStrokes preserves pixel-eraser mask strokes and eraser width is not double-multiplied', async () => {
  const { readFileSync } = await import('node:fs');
  const penStroke = { id: 'p1', color: '#111827', strokeWidth: 4.5, toolType: 'pen', points: [[20, 20, 0.5], [60, 20, 0.5]] };
  const eraserStroke = { id: 'e1', color: '#111827', strokeWidth: 4.5, toolType: 'eraser', points: [[20, 20, 0.5], [60, 20, 0.5]] };
  const erased = eraseIntersectingStrokes([penStroke, eraserStroke], [[35, 10], [35, 30]], 10);
  assert.equal(erased.removed, 1);
  assert.deepEqual(erased.strokes.map(s => s.id), ['e1']);

  const outline = strokeOutlinePoints({ id: 'ew', color: '#111827', strokeWidth: 10, toolType: 'eraser', points: [[0, 0, 0.5], [100, 0, 0.5]] });
  const ys = outline.map(p => p[1]);
  const renderedWidth = Math.max(...ys) - Math.min(...ys);
  // freehand.js scales eraser width once by 2.5 (expected ~25px, definitely not 50px+).
  assert.ok(renderedWidth > 18 && renderedWidth < 32, `unexpected eraser outline width: ${renderedWidth}`);

  const canvasSrc = readFileSync(new URL('../../src/notes/canvas.js', import.meta.url), 'utf8');
  assert.ok(!/isPixelEraser\s*\?\s*Math\.max\(8,\s*state\.width\s*\*\s*2\)/.test(canvasSrc), 'canvas.js must not double-multiply eraser width');
  assert.match(canvasSrc, /activeStroke\.toolType === 'eraser'/, 'canvas.js must render visible preview for pixel eraser');
});

test('enhanceDocumentImageData smoothly interpolates 8x8 illumination grid without hard tile seams', () => {
  const width = 64;
  const height = 64;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Shadowed paper background gradient sets per-tile cellMax; row y=20 holds a constant mid-tone
      // (lum = 105) so output stays unsaturated and any hard tile-border gain jump is exposed.
      const lum = y === 20 ? 105 : Math.round(160 + (x / (width - 1)) * 85);
      const o = (y * width + x) * 4;
      data[o] = lum;
      data[o + 1] = lum;
      data[o + 2] = lum;
      data[o + 3] = 255;
    }
  }
  enhanceDocumentImageData({ data, width, height });

  const y = 20;
  const row = [];
  for (let x = 0; x < width; x++) row.push(data[(y * width + x) * 4]);
  assert.ok(row[0] > 100 && row[0] < 245 && row[width - 1] > 10 && row[width - 1] < 120, `expected non-saturated gradient, got ${row[0]}..${row[width - 1]}`);

  let maxBoundaryJump = 0;
  for (const bx of [7, 15, 23, 31, 39, 47, 55]) {
    maxBoundaryJump = Math.max(maxBoundaryJump, Math.abs(row[bx + 1] - row[bx]));
  }
  assert.ok(maxBoundaryJump <= 8, `hard tile seam jump detected: ${maxBoundaryJump}`);
});

test('AtlasScannerPlugin caps document scan pages with setPageLimit', async () => {
  const { readFileSync } = await import('node:fs');
  const javaSrc = readFileSync(new URL('../../resources/android/java/AtlasScannerPlugin.java', import.meta.url), 'utf8');
  assert.match(javaSrc, /\.setPageLimit\(\s*12\s*\)/);
});
