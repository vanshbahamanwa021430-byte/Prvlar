// PDF page layout (0.9.9 foundation). Turns positioned text items into reading-order text:
// multi-column pages are read column by column, tables become Markdown tables, equation lines are kept as-is.
// items: [{ str, x, y (top, px from page top), w, h }], pageWidth. Pure; unit-tested.
const MATH = /[=±×÷∑∫√∂≤≥≈≠∞πθλμσΔΩ^]|\b(sin|cos|tan|log|ln|lim)\b/;
const CID_RE = /\(cid:\d+\)/gi;
const PUA_BULLET_RE = /[\uF0B7\uF0A7\uF0D8\u2022]/g;
const CTRL_PUA_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uE000-\uF8FF]/g;
const BAD_CHAR_RE = /[\uFFFD\uE000-\uF8FF\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const SAFE_CHAR_RE = /[\p{L}\p{N}.,;:!?'"’‘“”()[\]{}\-–—/+*=^%$€£¥₹&@#•·°±×÷∑∫√∂≤≥≈≠∞πθλμσΔΩ<>|\\~_`…]/u;
const LIGATURES = { '\uFB00': 'ff', '\uFB01': 'fi', '\uFB02': 'fl', '\uFB03': 'ffi', '\uFB04': 'ffl', '\uFB05': 'st', '\uFB06': 'st' };

export function cleanPdfText(raw) {
  return String(raw ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(PUA_BULLET_RE, '•')
    .replace(/[\uFB00-\uFB06]/g, ch => LIGATURES[ch] || ch)
    .replace(CID_RE, '')
    .replace(CTRL_PUA_RE, '')
    .replace(/([a-z])-[ \t]*\n[ \t]*([a-z])/g, '$1$2')
    .split('\n')
    .map(l => l.replace(/[ \t]{2,}/g, ' ').trim())
    .join('\n');
}

export function isGarbledText(text) {
  const s = String(text ?? '');
  const ns = s.replace(/\s+/g, '');
  if (!ns) return false;
  const cidMatches = s.match(CID_RE) || [];
  let noise = cidMatches.reduce((a, m) => a + m.length, 0);
  const stripped = s.replace(CID_RE, '');
  for (const ch of stripped) {
    if (/\s/.test(ch)) continue;
    if (BAD_CHAR_RE.test(ch) || !SAFE_CHAR_RE.test(ch)) noise++;
  }
  if (noise / ns.length > 0.12) return true;
  if (ns.length >= 30) {
    const tokens = stripped.trim().split(/\s+/).filter(Boolean);
    if (tokens.length >= 5) {
      const alphaWords = tokens.filter(t => /\p{L}{2,}/u.test(t)).length;
      if (alphaWords / tokens.length < 0.35) return true;
    } else {
      const alphaChars = (stripped.match(/\p{L}/gu) || []).length;
      if (alphaChars / ns.length < 0.35) return true;
    }
  }
  return false;
}

export function toLines(items, tol = 3) {
  const rows = [];
  for (const it of [...items].filter(i => String(i.str ?? '').trim()).sort((a, b) => a.y - b.y || a.x - b.x)) {
    const h = Math.abs(it.h || it.size || 10);
    const r = rows.find(r => Math.abs(r.y - it.y) <= Math.max(tol, h * 0.4));
    if (r) r.items.push(it); else rows.push({ y: it.y, items: [it] });
  }
  return rows.map(r => ({ y: r.y, items: r.items.sort((a, b) => a.x - b.x) }));
}
// A gutter is a vertical strip near the middle that no wide item crosses, on most lines.
export function findGutter(items, pageWidth) {
  if (!pageWidth || items.length < 20) return null;
  const lo = pageWidth * 0.3, hi = pageWidth * 0.7, step = pageWidth / 100;
  let best = null;
  for (let g = lo; g <= hi; g += step) {
    const cross = items.filter(i => i.x < g && i.x + (i.w || 0) > g).length;
    const left = items.filter(i => i.x + (i.w || 0) <= g).length, right = items.filter(i => i.x >= g).length;
    if (cross <= items.length * 0.05 && left > items.length * 0.2 && right > items.length * 0.2 && (!best || cross < best.cross)) best = { g, cross };
  }
  return best ? best.g : null;
}

function joinLineItems(lineItems) {
  let out = '', prevEnd = null;
  for (const it of lineItems) {
    const s = String(it.str ?? '');
    if (!s) continue;
    const h = Math.abs(it.h || it.size || 10);
    const gap = prevEnd == null ? 0 : (it.x || 0) - prevEnd;
    if (out && gap >= Math.max(1.2, h * 0.14) && !/\s$/.test(out) && !/^\s/.test(s)) out += ' ';
    out += s;
    prevEnd = (it.x || 0) + (it.w || 0);
  }
  return cleanPdfText(out).replace(/\n/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

function lineGroups(items, pageWidth) {
  const g = findGutter(items, pageWidth);
  if (g === null) return [toLines(items)];
  const spans = items.filter(i => i.x < g && i.x + (i.w || 0) > g);
  const left = items.filter(i => i.x + (i.w || 0) <= g), right = items.filter(i => i.x >= g);
  const top = spans.length ? Math.min(...left.concat(right).map(i => i.y)) : 0;
  const head = spans.filter(i => i.y < top + 1);
  const tail = spans.filter(i => !head.includes(i));
  return [head.length ? toLines(head) : [], toLines(left), toLines(right), tail.length ? toLines(tail) : []].filter(gr => gr.length);
}

export function layoutLines(items, pageWidth) {
  const out = [];
  for (const grp of lineGroups(items || [], pageWidth)) {
    for (const l of grp) {
      const text = joinLineItems(l.items);
      if (!text) continue;
      let size = 0, y0 = Infinity, y1 = -Infinity;
      for (const it of l.items) {
        const h = Math.abs(it.h || it.size || 10);
        if (String(it.str ?? '').trim()) size = Math.max(size, Math.abs(it.size || it.h || 0));
        const iy1 = it.y1 != null ? it.y1 : it.y;
        const iy0 = it.y0 != null ? it.y0 : iy1 - h;
        if (iy0 < y0) y0 = iy0;
        if (iy1 > y1) y1 = iy1;
      }
      out.push({ text, size: size || 10, y0: Number.isFinite(y0) ? y0 : 0, y1: Number.isFinite(y1) ? y1 : 0 });
    }
  }
  return out;
}

const cells = line => {
  const out = []; let cur = null;
  for (const it of line.items) {
    const s = String(it.str ?? '');
    const h = Math.abs(it.h || it.size || 10);
    const gap = cur ? (it.x || 0) - (cur.x + cur.w) : 0;
    if (cur && gap < 12) {
      if (gap >= Math.max(1.2, h * 0.14) && !/\s$/.test(cur.str) && !/^\s/.test(s)) cur.str += ' ';
      cur.str += s;
      cur.w = (it.x || 0) + (it.w || 0) - cur.x;
    } else out.push(cur = { str: s, x: it.x || 0, w: it.w || 0 });
  }
  return out.map(c => ({ ...c, str: cleanPdfText(c.str).replace(/\n/g, ' ').trim() }));
};
function render(lines) {
  const out = []; let i = 0;
  while (i < lines.length) {
    // table: 2+ consecutive lines with the same number (≥3) of well-separated cells
    const c0 = cells(lines[i]); let j = i + 1;
    if (c0.length >= 3) while (j < lines.length && cells(lines[j]).length === c0.length) j++;
    if (c0.length >= 3 && j - i >= 2) {
      const rows = lines.slice(i, j).map(l => cells(l).map(c => c.str.replace(/\|/g, '\\|')));
      out.push('| ' + rows[0].join(' | ') + ' |', '|' + rows[0].map(() => ' --- ').join('|') + '|', ...rows.slice(1).map(r => '| ' + r.join(' | ') + ' |'));
      i = j; continue;
    }
    const text = c0.map(c => c.str).filter(Boolean).join(' ').trim();
    if (text) {
      const isEq = MATH.test(text) && /=/.test(text) && text.length < 90 && (text.match(/[A-Za-z]{4,}/g) || []).length <= 2;
      out.push(isEq ? '$$ ' + text + ' $$' : text);
    }
    i++;
  }
  return out.join('\n');
}
export function layoutText(items, pageWidth) {
  return lineGroups(items || [], pageWidth).map(render).filter(Boolean).join('\n\n');
}

const cmpPos = (p1, y1, p2, y2) => (p1 - p2) || (y1 - y2);

// 0.9.10: split a PDF by its headings (larger text than the body), not by page. pages = [{ n, lines: [{ text, size, y0?, y1? }] }].
// Returns null when the document has fewer than two heading lines (then the per-page sections are kept).
export function pdfHeadingSections(pages, figureBands = []) {
  const all = pages.flatMap(p => (p.lines || []).map(l => ({
    ...l,
    page: p.n,
    text: cleanPdfText(l.text || '').replace(/\s+/g, ' ').trim()
  }))).filter(l => l.text);
  if (!all.length) return null;
  const w = new Map(); for (const l of all) { const k = Math.round(l.size || 0); if (k > 0) w.set(k, (w.get(k) || 0) + l.text.length); }
  const body = [...w.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 0; if (!body) return null;
  const isHead = l => l.size >= body * 1.15 && l.text.length >= 2 && l.text.length <= 90 && !/[.,;:!?]$/.test(l.text) && l.text.split(' ').length <= 14 && /\p{L}/u.test(l.text);
  const heads = all.filter(isHead); if (heads.length < 2) return null;
  const sizes = [...new Set(heads.map(h => Math.round(h.size)))].sort((a, b) => b - a);
  const seen = new Map(), uniq = t => { const b = t.slice(0, 75), n = (seen.get(b) || 0) + 1; seen.set(b, n); return n === 1 ? b : `${b} (${n})`; };
  const out = []; let cur = null;
  for (const l of all) {
    if (isHead(l)) {
      cur = { ref: uniq(l.text), title: l.text.slice(0, 75), level: Math.min(3, sizes.indexOf(Math.round(l.size)) + 1), text: '', page: l.page, _y0: l.y0 ?? 0, _pages: [l.page], figures: [] };
      out.push(cur);
      continue;
    }
    if (!cur) {
      cur = { ref: uniq('Introduction'), title: 'Introduction', level: 1, text: '', page: l.page, _y0: 0, _pages: [l.page], figures: [] };
      out.push(cur);
    }
    cur.text += l.text + '\n';
    cur._pages.push(l.page);
  }
  const bands = Array.isArray(figureBands) ? figureBands.filter(f => f && Number.isFinite(f.page)) : [];
  for (const f of bands) {
    const fy = ((f.y0 ?? 0) + (f.y1 ?? f.y0 ?? 0)) / 2;
    for (let i = 0; i < out.length; i++) {
      const s = out[i], next = out[i + 1];
      const afterStart = i === 0 || cmpPos(f.page, fy, s.page, s._y0) >= 0;
      const beforeEnd = !next || cmpPos(f.page, fy, next.page, next._y0) < 0;
      if (afterStart && beforeEnd) { s.figures.push({ page: f.page, y0: f.y0 ?? 0, y1: f.y1 ?? 0 }); break; }
    }
  }
  return out.map(s => {
    const text = cleanPdfText(s.text).trim();
    const pagesList = [...new Set([...s._pages, ...s.figures.map(f => f.page)])].sort((a, b) => a - b);
    return { ref: s.ref, title: s.title, level: s.level, text, page: s.page, pages: pagesList, figures: s.figures };
  }).filter(s => s.text || s.figures.length);
}
