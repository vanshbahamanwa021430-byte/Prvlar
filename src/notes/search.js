// Global search across Study Notes: title, subject tag, text blocks, handwriting OCR, and scanned document OCR.

function makeSnippet(text, query, radius = 42) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (!query) return clean.slice(0, radius * 2);
  const idx = clean.toLowerCase().indexOf(query);
  if (idx < 0) return clean.slice(0, radius * 2);
  const start = Math.max(0, idx - radius);
  const end = Math.min(clean.length, idx + query.length + radius);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';
  return `${prefix}${clean.slice(start, end)}${suffix}`;
}

export function searchStudyNotes(notes, query = '', subjectFilter = '') {
  const list = Array.isArray(notes) ? notes : [];
  const filter = String(subjectFilter || '').trim();
  const useFilter = filter && filter.toLowerCase() !== 'all';
  const q = String(query || '').trim().toLowerCase();

  const results = [];
  for (const note of list) {
    if (!note || typeof note !== 'object') continue;
    if (useFilter && String(note.subjectTag || '').toLowerCase() !== filter.toLowerCase()) continue;

    if (!q) {
      results.push({ note, matches: [] });
      continue;
    }

    const matches = [];
    if (String(note.title || '').toLowerCase().includes(q)) {
      matches.push({ source: 'title', snippet: makeSnippet(note.title, q) });
    }
    if (String(note.subjectTag || '').toLowerCase().includes(q)) {
      matches.push({ source: 'tag', snippet: String(note.subjectTag) });
    }

    const blocks = Array.isArray(note.blocks) ? note.blocks : [];
    for (const block of blocks) {
      if (!block || typeof block !== 'object') continue;
      if (block.type === 'text') {
        const text = String(block.content || '');
        if (text.toLowerCase().includes(q)) {
          matches.push({ source: 'text', snippet: makeSnippet(text, q) });
        }
      } else if (block.type === 'handwriting') {
        const ocr = String(block.recognizedText || '');
        if (ocr.toLowerCase().includes(q)) {
          matches.push({ source: 'handwriting', snippet: makeSnippet(ocr, q) });
        }
      } else if (block.type === 'scannedDoc') {
        const combined = [
          String(block.title || ''),
          String(block.ocrText || ''),
          ...(Array.isArray(block.pages) ? block.pages.map(p => String(p?.ocrText || '')) : [])
        ].filter(Boolean);
        for (const text of combined) {
          if (text.toLowerCase().includes(q)) {
            matches.push({ source: 'scan', snippet: makeSnippet(text, q) });
            break;
          }
        }
      }
    }

    if (matches.length) results.push({ note, matches });
  }

  return results.sort((a, b) => {
    if (a.note.pinned !== b.note.pinned) return a.note.pinned ? -1 : 1;
    if (q && b.matches.length !== a.matches.length) return b.matches.length - a.matches.length;
    return (Number(b.note.updatedAt) || 0) - (Number(a.note.updatedAt) || 0);
  });
}
