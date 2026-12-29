import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanPdfText, isGarbledText, layoutText, layoutLines, pdfHeadingSections } from '../../src/study/pdflayout.js';
import { formatSectionHTML } from '../../src/study/documents.js';
import { needsOcr } from '../../src/study/ocr.js';
import { outline } from '../../src/study/structure.js';
import { buildBlocks, applyOutline } from '../../src/ai/aimap.js';

test('cleanPdfText & isGarbledText detect computerized font mojibake and clean PUA bullets/cid tokens', () => {
  assert.equal(isGarbledText('(cid:12)(cid:44)(cid:88) \uE012\uE013\uE014 \uFFFD\uFFFD\uFFFD'), true);
  assert.equal(isGarbledText('Newton’s second law states that F = ma for a body of constant mass.'), false);
  assert.equal(isGarbledText('!@#$% ^&*() !@#$% ^&*() !@#$% ^&*() !@#$%'), true);
  assert.equal(cleanPdfText('\uF0B7 First point\ncon-\ntinues (cid:3) here'), '• First point\ncontinues here');
  assert.equal(cleanPdfText('ef\uFB01cient \uFB02ow\u0000 test'), 'efficient flow test');
  assert.equal(needsOcr('(cid:12)(cid:44)(cid:88) '.repeat(10), 1), true);
});

test('layoutLines orders items by coordinates with proper spacing', () => {
  const lines = layoutLines([
    { str: 'world', x: 95, y: 120, w: 50, h: 10 },
    { str: 'Hello', x: 40, y: 120, w: 50, h: 10 },
    { str: 'Pho', x: 40, y: 60, w: 24, h: 16 },
    { str: 'to', x: 64.2, y: 60, w: 14, h: 16 }
  ], 600);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].text, 'Photo');
  assert.equal(lines[0].size, 16);
  assert.ok(lines[0].y0 < lines[0].y1);
  assert.equal(lines[1].text, 'Hello world');
});

test('prose with = is NOT wrapped in $$ math, while real equations and pipe tables render as clean HTML', () => {
  const prose = layoutText([{ str: 'Note: mass = 5 kg in this experiment when temperature = 20 C.', x: 40, y: 10, w: 320, h: 10 }], 600);
  assert.doesNotMatch(prose, /\$\$/);
  const eq = layoutText([{ str: 'M = wL^2 / 8', x: 40, y: 10, w: 120, h: 10 }], 600);
  assert.equal(eq, '$$ M = wL^2 / 8 $$');

  const html = formatSectionHTML('Intro line.\n\n• Item one\n- Item two\n\n| Load | Moment |\n| --- | --- |\n| 10 | 20 |\n\n$$ M = wL^2 / 8 $$', {
    esc: s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])),
    mathHTML: tex => `<span class="katex">${tex}</span>`,
    visualsReady: () => true
  });
  assert.match(html, /<ul><li>Item one<\/li><li>Item two<\/li><\/ul>/);
  assert.match(html, /<table class="doc-table">/);
  assert.doesNotMatch(html, /\|\s*---\s*\|/);
  assert.match(html, /<span class="katex">M = wL\^2 \/ 8<\/span>/);
  assert.doesNotMatch(html, /\$\$/);

  const fallback = formatSectionHTML('$$ E = mc^2 $$', {
    esc: s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])),
    mathHTML: () => '',
    visualsReady: () => false
  });
  assert.doesNotMatch(fallback, /\$\$/);
  assert.match(fallback, /E = mc\^2/);
});

test('pdfHeadingSections -> aimap -> outline preserves multi-page spans and maps figure regions to their exact topic', () => {
  const pages = [
    { n: 1, lines: [{ text: '1 Bending Stress', size: 18, y0: 40, y1: 58 }, { text: 'Stress varies linearly from the neutral axis.', size: 12, y0: 80, y1: 92 }, { text: '2 Shear Force Diagrams', size: 18, y0: 420, y1: 438 }, { text: 'See the beam loading figure below.', size: 12, y0: 450, y1: 462 }] },
    { n: 2, lines: [{ text: 'The reaction at A equals wL/2.', size: 12, y0: 320, y1: 332 }] }
  ];
  const figs = [{ page: 1, y0: 470, y1: 680 }, { page: 2, y0: 60, y1: 290 }];
  const secs = pdfHeadingSections(pages, figs);
  assert.equal(secs.length, 2);
  assert.deepEqual(secs[0].figures, []);
  assert.deepEqual(secs[1].pages, [1, 2]);
  assert.equal(secs[1].figures.length, 2);

  // Preserved through AI map regrouping and outline()
  const doc = { id: 'd1', name: 'beam.pdf', sections: secs };
  const blocks = buildBlocks(doc);
  const remapped = applyOutline(doc, blocks, { title: 'Beams', outline: [{ title: 'Bending', level: 1, start: 0 }, { title: 'Shear', level: 1, start: 1 }] });
  const nodes = outline({ ...doc, sections: remapped });
  const shearNode = nodes.find(n => n.title === 'Shear');
  assert.equal(shearNode.figures.length, 2);
  assert.deepEqual(shearNode.pages, [1, 2]);
});
