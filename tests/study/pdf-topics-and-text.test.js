import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanPdfText, isGarbledText, layoutText, layoutLines, pdfHeadingSections } from '../../src/study/pdflayout.js';
import { formatSectionHTML, cropPdfRegions } from '../../src/study/documents.js';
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

test('cropPdfRegions loads PDF once per batch, reuses pages, and records null for failed regions', async () => {
  let loadCalls = 0, destroyCalls = 0;
  const pageCalls = [];
  const fakePdf = {
    async getPage(n) { pageCalls.push(n); return { n, getViewport: () => ({ height: 800 }) }; },
    async destroy() { destroyCalls++; }
  };
  const streamed = [];
  const res = await cropPdfRegions(
    new Uint8Array([1, 2, 3]),
    [
      { key: 'a', page: 1, y0: 10, y1: 120, scale: 1.8 },
      { key: 'b', page: 1, y0: 200, y1: 350, scale: 1.8 },
      { key: 'c', page: 2, y0: 50, y1: 200, scale: 1.8 },
      { key: 'd', page: 2, y0: 300, y1: 420, scale: 1.8 }
    ],
    {
      loadPdf: async () => { loadCalls++; return fakePdf; },
      renderRegion: async (page, y0) => {
        if (page.n === 1 && y0 === 200) throw new Error('crop boom');
        if (page.n === 2 && y0 === 300) return null;
        return `data:image/jpeg;base64,p${page.n}-${y0}`;
      },
      onResult: (k, v) => streamed.push([k, v])
    }
  );
  assert.equal(loadCalls, 1);
  assert.deepEqual(pageCalls, [1, 2]);
  assert.equal(destroyCalls, 1);
  assert.equal(res.get('a'), 'data:image/jpeg;base64,p1-10');
  assert.equal(res.get('b'), null);
  assert.equal(res.get('c'), 'data:image/jpeg;base64,p2-50');
  assert.equal(res.get('d'), null);
  assert.deepEqual(streamed, [
    ['a', 'data:image/jpeg;base64,p1-10'],
    ['b', null],
    ['c', 'data:image/jpeg;base64,p2-50'],
    ['d', null]
  ]);
});

test('hydrateTopicFigures uses batched cropPdfRegions and caches null/failed results in figCache', async () => {
  const { readRepoFile } = await import('../helpers/sources.js');
  const mainSrc = readRepoFile('src/ui/views/study.js');
  assert.match(mainSrc, /cropPdfRegions\s*\(/);
  assert.match(mainSrc, /figCache\.has\(key\)/);
  assert.match(mainSrc, /cacheTopicFig\(key,\s*null\)/);
});
