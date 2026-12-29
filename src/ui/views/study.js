import { outline, renderPdfPage, cropPdfRegions, formatSectionHTML } from '../../study/documents.js';
import { flowchartSVG, defaultCollapsed, childrenMap, chartNodes, levelNames } from '../../study/flowchart.js';
import { flatMap, matchSections } from '../../ai/aimap.js';
import { mathHTML, ready as visualsReady, preload as preloadVisuals, findCommonsImages } from '../../study/visuals.js';
import { askSection, explainSelection } from '../../ai/ai.js';
import { db, saveDocument, deleteDocumentData, getSetting, setSetting, getBlob } from '../../core/storage.js';
import { speechSupported } from '../../study/speech.js';
import { icon } from '../../core/icons.js';
import {
  state, ui, esc, current, docById, docTitle, fileGlyph, typeOf, typeLabel,
  byPage, unitOf, unitCount, studyable, studied, fmtDay, noteKey, explainKey,
  askKey, markVisited, backHead, seg, btnIcon, plural, reducedMotion, isWide,
  withoutTitle, reflow, paras, fmtAnswer, aiAvailable, aiName, requireAi,
  consentFor, render, persistNotes, writeJSON, draftKey, refresh, toast
} from '../context.js';
import { sectionCards } from './tools.js';

export const direction = () => state.layout !== 'auto' ? state.layout : (window.innerWidth < 760 ? 'vertical' : 'horizontal');
export const mapOpts = () => ({ collapsed: state.collapsed, direction: direction(), vWidth: Math.max(280, Math.min(560, (document.querySelector('.main')?.clientWidth || window.innerWidth) - 32)) });

export function docMenu(doc) {
  return `<div class="menu-wrap"><button class="icon-btn soft" data-action="toggleMenu" aria-label="More options" aria-haspopup="true" aria-expanded="${state.menu}">${icon('dots', 21)}</button>${state.menu ? `<div class="menu" role="menu"><button role="menuitem" data-action="remapAI"${state.busy ? ' disabled' : ''}>${icon('sparkles', 18)}${doc.mapBy === 'ai' ? 'Organise the map again with AI' : 'Organise the map with AI'}</button>${doc.originalSections ? `<button role="menuitem" data-action="restoreMap"${state.busy ? ' disabled' : ''}>${icon('restore', 18)}Use the original headings</button>` : ''}<button role="menuitem" data-view="test">${icon('test', 18)}Practice test</button><button role="menuitem" data-review="${esc(doc.id)}">${icon('cards', 18)}Study flashcards</button><button role="menuitem" data-action="exportOutline">${icon('download', 18)}Export mind map (Markdown)</button><button role="menuitem" data-view="chat">${icon('chat', 18)}Ask AI about this document</button><button role="menuitem" class="danger" data-del="${esc(doc.id)}">${icon('trash', 18)}Delete document</button></div>` : ''}</div>`;
}

export function studyHeader(doc) {
  const total = studyable(doc).length, done = studied(doc), last = state.lastStudied[doc.id];
  return `${backHead(docTitle(doc), docMenu(doc))}
<header class="doc-head"><span class="ftile-icon">${fileGlyph(typeOf(doc.name))}</span><div class="doc-head-text"><h1 class="title">${esc(docTitle(doc))}</h1>
<div class="chips"><span class="chip wide-only">${typeLabel(doc)}</span><span class="chip">${plural(unitCount(doc), unitOf(doc))}${doc.pages && !byPage(doc) ? ' · ' + plural(doc.pages, 'page') : ''}</span>${total ? `<span class="chip">${done} of ${total} studied</span>` : ''}${last ? `<span class="chip wide-only">Last studied: ${fmtDay(last)}</span>` : ''}${doc.mapBy === 'ai' ? `<span class="chip ai">${icon('sparkles', 13)}Organised by AI</span>` : ''}</div></div><div class="doc-head-menu">${docMenu(doc)}</div></header>`;
}

export function remapNudge(doc) {
  if (doc.originalSections || !flatMap(doc) || state.nudgeHidden[doc.id]) return '';
  const unit = levelNames(doc)[1];
  const what = unit === 'Page' ? 'This map follows the PDF’s pages, not its topics.' : unit === 'Slide' ? 'This map follows the slides, not their topics.' : 'This map has only one level of headings.';
  return `<section class="ai-nudge" aria-label="Organise the map with AI"><span class="ask-icon">${icon('sparkles', 20)}</span><div class="nudge-text"><b>${what}</b><span>AI can organise it into topics and sections. Your text stays exactly the same, and you can switch back.</span></div>
<div class="nudge-actions"><button class="btn primary sm" data-action="remapAI">${icon('sparkles', 17)}Organise with AI</button><button class="icon-btn sm" data-action="hideNudge" aria-label="Hide this suggestion" title="Hide">${icon('x', 18)}</button></div></section>`;
}

const remapWorking = () => `<div class="working remap-working" role="status"><span class="spin"></span><div><b>Smarty is organising your map…</b><p class="fine">The AI reads the start of each paragraph and groups them into topics. This usually takes under a minute; an offline AI on a PC can take several minutes.</p></div></div>`;

export function mapTools(doc) {
  const nodes = chartNodes(outline(doc)), kids = childrenMap(nodes), dir = direction();
  const foldable = nodes.some(n => n.depth > 0 && kids.get(n.id).length);
  return `<div class="map-tools">
<div class="tool-group">${btnIcon('zoomOut', 'Zoom out', 'zoomOut')}<button class="zoom-read" data-action="zoomReset" title="Reset zoom" aria-label="Zoom ${Math.round(state.zoom * 100)} percent, reset">${Math.round(state.zoom * 100)}%</button>${btnIcon('zoomIn', 'Zoom in', 'zoomIn')}</div>
<div class="tool-group">${btnIcon('zoomFit', 'Fit to screen', 'fit')}${btnIcon('flipLayout', dir === 'vertical' ? 'Lay out side by side' : 'Lay out top to bottom', 'flow')}${foldable ? btnIcon(state.collapsed.size ? 'expandAll' : 'foldAll', state.collapsed.size ? 'Open all branches' : 'Fold all branches', state.collapsed.size ? 'chevD' : 'outline') : ''}</div>
<button class="btn primary sm add-note" data-action="addNote">${icon('note', 18)}<span>Add note</span></button></div>`;
}

export function mapPanel(doc) {
  const nodes = chartNodes(outline(doc));
  if (state.collapsedFor !== doc.id) { state.collapsed = defaultCollapsed(nodes); state.collapsedFor = doc.id; }
  const opts = mapOpts(), dir = opts.direction; state.lastDir = dir;
  const animate = state.animatedFor !== doc.id && !reducedMotion();
  state.animatedFor = doc.id;
  const selected = nodes.some(n => n.id === state.selected) ? state.selected : nodes[0].id;
  const { svg } = flowchartSVG(nodes, { ...opts, selected, scale: state.zoom, animate, visited: new Set(state.visited[doc.id] || []) });
  const names = levelNames(doc), maxDepth = Math.min(4, Math.max(...nodes.map(n => n.depth)));
  return `<div class="atlas ${dir === 'vertical' ? 'is-v' : 'is-h'}"><div class="chartwrap ${dir === 'vertical' ? 'is-v' : 'is-h'}" id="chartwrap">${svg}</div>
<ul class="legend" aria-label="Map key">${names.slice(1, maxDepth + 1).map((nm, i) => `<li><span class="swatch fc-l${i + 1}"></span>${nm}</li>`).join('')}<li><span class="key-ring"></span>Not studied</li><li><span class="key-done">${icon('check', 11, '', 3)}</span>Studied</li></ul></div>`;
}

export function outlinePanel(doc) {
  const nodes = outline(doc).filter(n => n.id !== 'root'), seen = new Set(state.visited[doc.id] || []);
  return `<ol class="outline-list card">${nodes.map(n => `<li><button class="ol-row d${Math.min(n.depth, 4)}" data-node="${esc(n.id)}"><span class="ol-mark${seen.has(n.id) ? ' is-done' : ''}">${seen.has(n.id) ? icon('check', 13, '', 3) : ''}</span><span class="ol-title">${esc(n.title)}</span>${state.notes[noteKey(n.id)] ? `<span class="ol-note" title="Has notes">${icon('sticky', 15)}</span>` : ''}${icon('chevR', 18, 'ol-chev')}</button></li>`).join('')}</ol>`;
}

export function notesPanel(doc) {
  const nodes = outline(doc).filter(n => n.id !== 'root' && (state.notes[noteKey(n.id)] || '').trim());
  return `<section class="card notes-card"><h2 class="h2">${icon('note', 20)}Notes about the whole document</h2>
<textarea class="input notes-area" data-note="root" placeholder="Write anything about this document…">${esc(state.notes[noteKey('root')] || '')}</textarea><p class="fine" data-note-status="root">Saved on this device as you type.</p></section>
${nodes.length ? `<h2 class="section-h">Section notes <span class="count">${nodes.length}</span></h2><ul class="results-list">${nodes.map(n => `<li><button class="result-row" data-node="${esc(n.id)}" data-tab="notes"><span class="result-title">${esc(n.title)}</span><span class="result-snip">${esc(String(state.notes[noteKey(n.id)]).slice(0, 220))}</span></button></li>`).join('')}</ul>`
    : '<p class="muted empty-line">Notes you write in a section appear here.</p>'}`;
}

export function viewStudy(doc) {
  const tab = state.studyTab;
  const body = state.busy === 'remap' && tab !== 'notes' ? remapWorking() : tab === 'map' ? mapPanel(doc) : tab === 'outline' ? outlinePanel(doc) : notesPanel(doc);
  return `<div class="view wide">${studyHeader(doc)}<div class="study-bar">${seg('stab', tab, [['map', 'Map', 'map'], ['outline', 'Outline', 'outline'], ['notes', 'Notes', 'sticky']])}${tab === 'map' && state.busy !== 'remap' ? mapTools(doc) : ''}</div>${tab !== 'notes' && state.busy !== 'remap' ? remapNudge(doc) : ''}${body}</div>`;
}

/* ---------- shared figure/message helpers ---------- */
export const pageOf = src => Number((String(src || '').match(/\bpage\s*(\d+)/i) || [])[1]) || 0;

export function figButtons(m) {
  const set = new Map();
  for (const x of m.sources || []) { const d = docById(x.docId), n = pageOf(x.ref); if (n && d?.figPages?.includes(n)) set.set(d.id + ':' + n, n); }
  const d = current();
  if (!m.sources && d?.figPages) for (const mm of String(m.text).matchAll(/\[page\s*(\d+)\]/gi)) if (d.figPages.includes(+mm[1])) set.set(d.id + ':' + mm[1], +mm[1]);
  return set.size ? `<div class="sm-src">${[...set].slice(0, 4).map(([k, n]) => `<button class="chip fig-chip" data-figpage="${esc(k)}">${icon('file', 13)} Figure · p. ${n}</button>`).join('')}</div>` : '';
}

export function msgExtras(m, scope, i) {
  if (m.role === 'user') return '';
  const imgs = m.images ? (m.images.length ? `<div class="cm-imgs">${m.images.slice(0, 3).map(x => `<figure class="cm-img"><button class="zoomable" data-zoom="${esc(x.thumb)}" aria-label="Zoom picture"><img src="${esc(x.thumb)}" alt="${esc(x.title)}" loading="lazy"></button><figcaption>${esc(x.title)} · ${esc(x.author)} · <a href="${esc(x.licenseUrl || x.page)}" target="_blank" rel="noopener">${esc(x.license)}</a> · <a href="${esc(x.page)}" target="_blank" rel="noopener">Wikimedia Commons</a></figcaption></figure>`).join('')}</div>` : '<p class="fine">No freely licensed picture found.</p>') : '';
  return `${m.general ? `<span class="chip warn gen-badge">${icon('info', 13)} Not from your documents</span>` : ''}${figButtons(m)}${imgs}<div class="msg-tools"><button class="link-btn" data-findimg="${scope}:${i}"${state.busy ? ' disabled' : ''}>${icon('search', 14)}Find image</button></div>`;
}

export async function findImage(scope, i) {
  const th = scope === 'smarty' ? state.smartyChat : state.chats[state.doc];
  const m = th?.[i];
  if (!m || state.busy) return;
  const q = m.topic || th[i - 1]?.text || '';
  if (!q.trim()) return;
  state.busy = 'img';
  render();
  try { m.images = await findCommonsImages(q.slice(0, 80)); } finally { state.busy = ''; }
  render();
}

export function areaSelect(img, done) {
  const box = img.parentElement;
  box.classList.add('area-mode');
  let st = null;
  const r = document.createElement('div');
  r.className = 'area-rect';
  box.appendChild(r);
  const pt = e => { const b = img.getBoundingClientRect(); return [Math.max(0, Math.min(b.width, e.clientX - b.left)), Math.max(0, Math.min(b.height, e.clientY - b.top)), b]; };
  const draw = (a, c) => { const ib = img.getBoundingClientRect(), bb = box.getBoundingClientRect(); Object.assign(r.style, { left: ib.left - bb.left + Math.min(a[0], c[0]) + 'px', top: ib.top - bb.top + Math.min(a[1], c[1]) + 'px', width: Math.abs(c[0] - a[0]) + 'px', height: Math.abs(c[1] - a[1]) + 'px' }); };
  img.addEventListener('pointerdown', e => { e.preventDefault(); st = pt(e); img.setPointerCapture?.(e.pointerId); });
  img.addEventListener('pointermove', e => { if (st) draw(st, pt(e)); });
  img.addEventListener('pointerup', e => {
    if (!st) return;
    const en = pt(e), b = en[2], sx = img.naturalWidth / b.width, sy = img.naturalHeight / b.height;
    const x = Math.min(st[0], en[0]), y = Math.min(st[1], en[1]), w = Math.abs(en[0] - st[0]), h = Math.abs(en[1] - st[1]);
    st = null;
    if (w < 12 || h < 12) return;
    const c = document.createElement('canvas');
    const scale = Math.min(1, 1400 / Math.max(w * sx, h * sy));
    c.width = Math.round(w * sx * scale);
    c.height = Math.round(h * sy * scale);
    c.getContext('2d').drawImage(img, x * sx, y * sy, w * sx, h * sy, 0, 0, c.width, c.height);
    done(c.toDataURL('image/jpeg', 0.85));
  });
}

export function zoomImage(src) {
  const o = document.createElement('div');
  o.className = 'zoom-ov';
  o.setAttribute('role', 'dialog');
  o.innerHTML = `<div class="zoom-in"><img alt="Zoomed picture"></div><button class="icon-btn round zoom-x" aria-label="Close">✕</button>`;
  o.querySelector('img').src = src;
  o.addEventListener('click', e => { if (e.target === o || e.target.closest('.zoom-x')) o.remove(); });
  const im = o.querySelector('img');
  let area = false;
  im.addEventListener('click', e => { if (!area) e.currentTarget.classList.toggle('is-big'); });
  const sb = document.createElement('button');
  sb.className = 'btn primary zoom-area';
  sb.innerHTML = `${icon('smarty', 16)} Select an area for Smarty`;
  sb.addEventListener('click', e => {
    e.stopPropagation();
    if (area) return;
    area = true;
    sb.textContent = 'Drag over the part to explain';
    areaSelect(im, url => { o.remove(); runSelExplain({ text: '', image: url }, [url]).catch(err => toast(err.message, 'error')); });
  });
  o.appendChild(sb);
  document.body.appendChild(o);
}

export async function showFigure(key) {
  const i = key.lastIndexOf(':'), docId = key.slice(0, i), n = +key.slice(i + 1);
  const bytes = await getBlob('pdf:' + docId);
  if (!bytes) throw Error('The original PDF is not stored for this document. Import it again to see its pages.');
  zoomImage(await renderPdfPage(bytes, n));
}

export const SEL_AREAS = '.reading, .notes-area, .ocr-text, .doc-text, .pdf-text, .explain-text';
function blockText(el) { return (el?.innerText || el?.textContent || '').trim(); }
export function readSelection() {
  const ae = document.activeElement;
  if (ae && ae.matches?.('textarea.notes-area, textarea.ocr-text')) {
    const v = ae.value, a = ae.selectionStart, b = ae.selectionEnd;
    const text = v.slice(a, b).trim();
    return text.length >= 3 ? { text, before: v.slice(Math.max(0, a - 600), a), after: v.slice(b, b + 600) } : null;
  }
  const sel = window.getSelection?.();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const text = sel.toString().trim();
  if (text.length < 3) return null;
  const r = sel.getRangeAt(0);
  const host = (r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer : r.commonAncestorContainer.parentElement);
  if (!host?.closest?.(SEL_AREAS)) return null;
  const blk = n => (n.nodeType === 1 ? n : n.parentElement)?.closest('p, li, h1, h2, h3, h4, pre, blockquote, td, div.reading > *');
  const first = blk(r.startContainer), last = blk(r.endContainer);
  return { text, before: blockText(first?.previousElementSibling), after: blockText(last?.nextElementSibling), rect: r.getBoundingClientRect() };
}
export function selButton() {
  let b = document.getElementById('sm-sel-btn');
  if (!b) {
    b = document.createElement('button');
    b.id = 'sm-sel-btn';
    b.className = 'sm-sel-btn';
    b.type = 'button';
    b.hidden = true;
    b.innerHTML = `${icon('smarty', 16)} Smarty explains`;
    b.addEventListener('pointerdown', e => e.preventDefault());
    b.addEventListener('click', () => ui.actions.explainSel());
    document.body.appendChild(b);
  }
  return b;
}
export async function runSelExplain(sel, images = []) {
  const ai = requireAi('get explanations');
  if (!confirm(images.length ? 'Send the selected picture area to Smarty for an explanation?' : 'Send the selected text (and a line of context around it) to Smarty for an explanation?')) return;
  const doc = current();
  state.selExp = { ...sel, busy: true };
  render();
  try {
    state.selExp = { ...sel, explanation: await explainSelection({ title: doc ? docTitle(doc) : '', selection: sel.text || '', before: sel.before || '', after: sel.after || '' }, ai, images) };
  } catch (e) {
    state.selExp = { ...sel, error: e?.message || String(e) };
  }
  render();
}

export function revealComposer(id) {
  if (id === 'askq' && isWide()) return;
  const el = document.getElementById(id);
  if (el) try { el.scrollIntoView({ block: 'nearest' }); } catch { el.scrollIntoView(false); }
}

export async function sendAsk(question) {
  const doc = current(), node = outline(doc).find(n => n.id === state.selected);
  if (!node?.text || !question.trim() || state.busy) return;
  const ai = requireAi('ask questions');
  if (!consentFor(doc)) return;
  const k = askKey(doc.id, node.id), thread = state.asks[k] || (state.asks[k] = []);
  thread.push({ role: 'user', text: question.trim() });
  state.askDraft = ''; state.busy = 'ask'; render(); revealComposer('askq');
  try {
    const answer = await askSection(node.title, node.text, question.trim(), ai, thread.slice(0, -1));
    thread.push({ role: 'ai', text: answer });
    setSetting(k, thread.slice(-30)).catch(() => {});
  } catch (e) { thread.pop(); state.askDraft = question; throw e; } finally { state.busy = ''; }
  render(); revealComposer('askq');
}

/* ---------- section & inline PDF topic figures ---------- */
const figCache = new Map();
let sectionVisualsLoading = false;
function cacheTopicFig(key, url) {
  if (figCache.size >= 80) figCache.delete(figCache.keys().next().value);
  figCache.set(key, url);
}
function pagesForNode(node) {
  if (Array.isArray(node.pages) && node.pages.length) return node.pages;
  if (node.page) return [node.page];
  const m = String(node.source || '').match(/pp?\.\s*(\d+)(?:\s*[–-]\s*(\d+))?/i);
  if (m) {
    const lo = Number(m[1]), hi = Number(m[2] || m[1]);
    return Array.from({ length: Math.min(8, Math.max(1, hi - lo + 1)) }, (_, k) => lo + k);
  }
  const p = pageOf(node.source);
  return p ? [p] : [];
}
function topicFigsHTML(doc, node) {
  let list = Array.isArray(node.figures) && node.figures.length ? node.figures : [];
  if (!list.length && Array.isArray(doc.figPages) && doc.figPages.length) {
    list = pagesForNode(node).filter(p => doc.figPages.includes(p)).map(p => ({ page: p, full: true }));
  }
  if (!list.length) return '';
  const seen = new Set();
  const uniq = list.filter(f => {
    const k = `${f.page}:${f.full ? 'full' : `${f.y0 ?? 0}:${f.y1 ?? ''}`}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, 8);
  return `<div class="topic-figs" data-figdoc="${esc(doc.id)}">${uniq.map((f, idx) => {
    const key = `${doc.id}:${f.page}:${f.full ? 'full' : `${f.y0 ?? 0}:${f.y1 ?? ''}`}`;
    const cached = figCache.get(key);
    const label = f.full ? `Figure · page ${f.page}` : `Figure ${idx + 1} · page ${f.page}`;
    const media = cached
      ? `<button class="zoomable" data-zoom="${esc(cached)}" aria-label="Zoom ${esc(label)}"><img src="${esc(cached)}" alt="${esc(label)}" loading="lazy"></button>`
      : figCache.has(key)
        ? `<div class="topic-fig-slot is-fallback"><span>Tap “View full page” below to inspect.</span></div>`
        : `<div class="topic-fig-slot" data-figkey="${esc(key)}" data-figdoc="${esc(doc.id)}" data-figp="${f.page}" data-figlabel="${esc(label)}"${f.full ? '' : ` data-y0="${f.y0 ?? 0}" data-y1="${f.y1 ?? ''}"`}><span class="spin"></span><span>Loading figure…</span></div>`;
    return `<figure class="topic-fig">${media}<figcaption><span>${esc(label)}</span><button class="link-btn" data-figpage="${esc(doc.id)}:${f.page}">View full page ${f.page}</button></figcaption></figure>`;
  }).join('')}</div>`;
}
function applyTopicFigSlot(slot, url, msg = 'Tap “View full page” below to inspect.') {
  if (!slot?.isConnected) return;
  if (url) {
    const label = slot.dataset.figlabel || `Figure · page ${slot.dataset.figp || ''}`;
    slot.outerHTML = `<button class="zoomable" data-zoom="${esc(url)}" aria-label="Zoom ${esc(label)}"><img src="${esc(url)}" alt="${esc(label)}" loading="lazy"></button>`;
  } else {
    slot.removeAttribute('data-figkey');
    slot.classList.add('is-fallback');
    slot.innerHTML = `<span>${esc(msg)}</span>`;
  }
}
export async function hydrateTopicFigures(root) {
  const slots = [...root.querySelectorAll('.topic-fig-slot[data-figkey]:not([data-loading])')];
  if (!slots.length) return;
  const byDoc = new Map();
  for (const s of slots) {
    const key = s.dataset.figkey;
    if (figCache.has(key)) { applyTopicFigSlot(s, figCache.get(key)); continue; }
    s.dataset.loading = '1';
    const id = s.dataset.figdoc;
    if (!byDoc.has(id)) byDoc.set(id, []);
    byDoc.get(id).push(s);
  }
  for (const [docId, docSlots] of byDoc.entries()) {
    let bytes = null;
    try { bytes = await getBlob('pdf:' + docId); } catch { /* ignore */ }
    if (!bytes) {
      for (const s of docSlots) { cacheTopicFig(s.dataset.figkey, null); applyTopicFigSlot(s, null, 'Original PDF not stored on this device.'); }
      continue;
    }
    const slotByKey = new Map();
    const regions = [];
    for (const s of docSlots) {
      const key = s.dataset.figkey;
      if (!slotByKey.has(key)) slotByKey.set(key, []);
      slotByKey.get(key).push(s);
      if (slotByKey.get(key).length > 1) continue;
      const p = Number(s.dataset.figp);
      const hasBand = s.dataset.y0 !== undefined && s.dataset.y1 !== undefined && s.dataset.y1 !== '';
      regions.push({ key, page: p, y0: hasBand ? Number(s.dataset.y0) : 0, y1: hasBand ? Number(s.dataset.y1) : undefined, scale: hasBand ? 1.8 : 1.4 });
    }
    try {
      await cropPdfRegions(bytes, regions, {
        onResult: (key, url) => {
          cacheTopicFig(key, url || null);
          for (const s of slotByKey.get(key) || []) applyTopicFigSlot(s, url);
        }
      });
    } catch {
      for (const [key, list] of slotByKey.entries()) {
        if (!figCache.has(key)) cacheTopicFig(key, null);
        for (const s of list) applyTopicFigSlot(s, figCache.get(key));
      }
    }
  }
}

export function askPanel(doc, node) {
  const k = askKey(doc.id, node.id), thread = state.asks[k] || [];
  if (!(k in state.asks)) { state.asks[k] = []; getSetting(k).then(v => { if (Array.isArray(v) && v.length) { state.asks[k] = v; if (state.view === 'section' && state.selected === node.id) render(); } }).catch(() => {}); }
  const prompts = [['Explain this in simpler words', 'bulb'], ['Give real examples', 'target'], ['What are common mistakes?', 'alert'], ['Summarize key points', 'outline']];
  return `<section class="card ask" aria-labelledby="ask-h"><div class="ask-head"><span class="ask-icon">${icon('brain', 22)}</span><h2 id="ask-h">Ask AI about this section</h2></div>
${thread.length ? `<div class="thread">${thread.map((m, i) => `<div class="msg ${m.role}">${m.role === 'user' ? esc(m.text) : fmtAnswer(m.text, doc)}${msgExtras(m, 'chat', i)}</div>`).join('')}${state.busy === 'ask' ? '<div class="msg ai typing"><span></span><span></span><span></span></div>' : ''}</div>` : ''}
${!aiAvailable() ? `<p class="muted">Set up an AI service to ask questions about this section.</p><button class="btn outline" data-view="settings">${icon('settings', 18)}Open AI settings</button>` : `
<div class="prompts">${prompts.map(([p, ic]) => `<button class="prompt" data-prompt="${esc(p)}" data-scope="section"${state.busy ? ' disabled' : ''}>${icon(ic, 18)}<span>${p}</span></button>`).join('')}</div>
<div class="composer"><textarea class="input" id="askq" rows="2" placeholder="Type your question…" aria-label="Your question about this section">${esc(state.askDraft || '')}</textarea><button class="send" data-action="askSend" aria-label="Send"${state.busy ? ' disabled' : ''}>${state.busy === 'ask' ? '<span class="spin"></span>' : icon('send', 19)}</button></div>
<p class="fine">Uses ${esc(aiName())}. Text from this section is sent.</p>`}
${thread.length ? `<button class="link-btn" data-action="clearAsk">Clear this conversation</button>` : ''}
</section>`;
}

export function viewSection(doc) {
  const nodes = outline(doc), byId = new Map(nodes.map(n => [n.id, n]));
  const node = byId.get(state.selected);
  if (!node || node.id === 'root') { state.view = 'study'; return viewStudy(doc); }
  const i = nodes.indexOf(node), prev = nodes[i - 1] && nodes[i - 1].id !== 'root' ? nodes[i - 1] : null, next = nodes[i + 1];
  if (node.text) markVisited(doc.id, node.id);
  const children = nodes.filter(n => n.parent === node.id);
  const k = explainKey(doc.id, node.id);
  if (node.text && !(k in state.explain)) {
    state.explain[k] = '';
    getSetting(k).then(v => { if (v) { state.explain[k] = v; if (state.view === 'section' && state.doc === doc.id && state.selected === node.id) render(); } }).catch(() => {});
  }
  const exp = state.explain[k], tab = state.sectionTab, wide = isWide();
  const bodyText = node.text ? reflow(withoutTitle(node.text, node.title)) : '';
  if (bodyText && !visualsReady() && !sectionVisualsLoading && /[$|]|\\\[|\\\(/.test(bodyText)) {
    sectionVisualsLoading = true;
    preloadVisuals().then(() => { sectionVisualsLoading = false; if (state.view === 'section' && state.doc === doc.id && state.selected === node.id) render(); }).catch(() => { sectionVisualsLoading = false; });
  }
  const figsHTML = topicFigsHTML(doc, node);
  const content = `<article class="content">${node.text ? `<div class="reading">${formatSectionHTML(bodyText, { esc, mathHTML, visualsReady })}</div>` : (figsHTML ? '' : '<p class="muted">This heading has no text of its own. Open one of its parts:</p>')}${figsHTML}
${children.length ? `<ul class="results-list sub-list">${children.map(c => `<li><button class="result-row" data-node="${esc(c.id)}"><span class="result-title">${esc(c.title)}</span>${icon('chevR', 18)}</button></li>`).join('')}</ul>` : ''}
${node.text ? (exp ? `<aside class="simple">${'<span class="simple-icon">' + icon('bulb', 17) + '</span>'}<div><h3>In simple words</h3>${paras(exp)}</div></aside>`
    : `<aside class="simple is-empty"><span class="simple-icon">${icon('bulb', 17)}</span><div><h3>In simple words</h3><p>Get a plain-language explanation of this section.</p><button class="link-btn" data-stab="explain">Explain it for me</button></div></aside>`) : ''}
<p class="ref">${icon('file', 15)}From ${esc(doc.name)}: ${esc(node.source)}</p></article>`;
  const explain = `<section class="explain-panel">${node.text ? `<div class="card explain-card"><div class="ask-head"><span class="ask-icon amber">${icon('bulb', 20)}</span><h2>In simple words</h2></div>
${exp ? `<div class="explain-text">${paras(exp)}</div><p class="fine">Written by AI from this section only. Check it against your document.</p>` : '<p>Get a plain-language explanation of this section. Only this section’s text is sent, after you confirm.</p>'}
${!aiAvailable() ? `<button class="btn outline" data-view="settings">${icon('settings', 18)}Set up AI in Settings</button>` : `<button class="btn${exp ? ' outline' : ' primary'}" data-action="explain"${state.busy ? ' disabled' : ''}>${state.busy === 'explain' ? '<span class="spin"></span>Smarty is explaining…' : exp ? icon('restore', 18) + 'Explain again' : icon('sparkles', 18) + 'Explain in simple words'}</button>`}</div>`
    : '<p class="muted empty-line">This heading has no text of its own, so there is nothing to explain. Open one of its parts from the Content tab.</p>'}
${wide || !node.text ? '' : askPanel(doc, node)}</section>`;
  const notes = `<section class="card notes-card"><h2 class="h2">${icon('note', 20)}Your notes</h2><textarea class="input notes-area" data-note="${esc(node.id)}" placeholder="Write what you want to remember…">${esc(state.notes[noteKey(node.id)] || '')}</textarea><p class="fine" data-note-status="${esc(node.id)}">Saved on this device as you type.</p></section>`;
  const body = tab === 'explain' ? explain : tab === 'notes' ? notes : tab === 'cards' ? sectionCards(doc, node) : content;
  const pager = `<div class="pager">${prev ? `<button class="btn outline" data-node="${esc(prev.id)}" aria-label="Previous: ${esc(prev.title)}">${icon('chevL', 18)}<span>Previous</span></button>` : '<span></span>'}${next ? `<button class="btn outline" data-node="${esc(next.id)}" aria-label="Next: ${esc(next.title)}"><span>Next</span>${icon('chevR', 18)}</button>` : ''}</div>`;
  const listenBtn = node.text && speechSupported() ? `<button class="icon-btn soft${state.speaking === node.id ? ' is-on' : ''}" data-speak="${esc(node.id)}" aria-label="${state.speaking === node.id ? 'Stop reading aloud' : 'Read aloud'}" title="${state.speaking === node.id ? 'Stop reading' : 'Read aloud'}">${icon(state.speaking === node.id ? 'stop' : 'volume', 20)}</button>` : '';
  const crumbs = `<div class="crumbs-row"><nav class="crumbs" aria-label="Where you are"><span class="crumb-icon">${fileGlyph(typeOf(doc.name))}</span><button data-action="showOnMap">${esc(docTitle(doc))}</button><span class="crumb-sep" aria-hidden="true">/</span><span class="crumb-here">${esc(node.title)}</span></nav>
 <div class="crumb-actions">${listenBtn}<button class="icon-btn soft" data-action="showOnMap" aria-label="Show on the map" title="Show on the map">${icon('map', 20)}</button></div></div>`;
  return `<div class="view wide">${backHead(docTitle(doc), `${listenBtn}<button class="icon-btn soft" data-action="showOnMap" aria-label="Show on the map" title="Show on the map">${icon('map', 20)}</button><button class="icon-btn soft" data-stab="explain" aria-label="Smarty explains" title="Smarty explains">${icon('smarty', 20)}</button>`)}
${crumbs}<h2 class="section-title">${esc(node.title)}</h2>
<div class="section-grid${wide && node.text ? ' has-side' : ''}"><div class="section-main">${seg('stab2', tab, [['content', 'Content', 'read'], ['explain', 'Smarty explains', 'smarty'], ['notes', 'Notes', 'sticky'], ['cards', 'Cards', 'cards']])}${body}${pager}</div>
${wide && node.text ? `<aside class="section-side">${askPanel(doc, node)}</aside>` : ''}</div></div>`;
}

export function mapMarkdown(doc) {
  const lines = [`# ${docTitle(doc)}`, ''];
  const rootNote = state.notes[noteKey('root', doc.id)]; if (rootNote) lines.push(`> ${rootNote.replace(/\n/g, '\n> ')}`, '');
  const seen = new Set(state.visited[doc.id] || []);
  for (const n of outline(doc)) {
    if (n.id === 'root') continue;
    lines.push(`${'  '.repeat(Math.max(0, n.depth - 1))}- ${seen.has(n.id) ? '[x] ' : ''}${n.title}`);
    const note = state.notes[noteKey(n.id, doc.id)];
    if (note && note.trim()) lines.push(`${'  '.repeat(n.depth)}- Note: ${note.trim().replace(/\n+/g, ' ')}`);
  }
  return lines.join('\n') + '\n';
}

export async function setStructure(doc, sections, extra = {}) {
  const id = doc.id;
  if (!(await db.documents.get(id))) return false;
  const map = matchSections(doc.sections, sections), moved = {};
  for (const k of Object.keys(state.notes)) {
    if (!k.startsWith(id + '::s')) continue;
    const j = map.get(Number(k.slice(id.length + 3))), note = state.notes[k], to = j === undefined ? 'root' : 's' + j;
    delete state.notes[k];
    if (String(note).trim()) moved[to] = moved[to] ? moved[to] + '\n\n' + note : note;
  }
  for (const [to, note] of Object.entries(moved)) { const key = `${id}::${to}`; state.notes[key] = state.notes[key] ? state.notes[key] + '\n\n' + note : note; }
  persistNotes();
  state.visited[id] = [...new Set((state.visited[id] || []).map(v => map.get(Number(String(v).slice(1)))).filter(j => j !== undefined).map(j => 's' + j))];
  writeJSON('prvlar-visited', state.visited);
  await db.settings.where('key').startsWith('explain::' + id).delete();
  await db.settings.where('key').startsWith('ask::' + id).delete();
  for (const k of Object.keys(state.explain)) if (k.startsWith('explain::' + id)) delete state.explain[k];
  for (const k of Object.keys(state.asks)) if (k.startsWith('ask::' + id)) delete state.asks[k];
  if (!(await db.documents.get(doc.id))) return false;
  const updated = { ...doc, ...extra, sections };
  await saveDocument(updated);
  state.docs = state.docs.map(d => d.id === id ? updated : d);
  Object.assign(state, { selected: 'root', collapsedFor: null, animatedFor: null, studyTab: 'map', menu: false });
  return true;
}

export async function deleteDoc(id) {
  const d = state.docs.find(x => x.id === id);
  state.menu = false;
  if (!d || !confirm(`Delete “${docTitle(d)}” with its notes and flashcards? Your test results and study time are kept.`)) return render();
  await deleteDocumentData(id);
  state.cards = state.cards.filter(c => c.documentId !== id);
  for (const k of Object.keys(state.explain)) if (k.startsWith('explain::' + id)) delete state.explain[k];
  for (const k of Object.keys(state.asks)) if (k.startsWith('ask::' + id)) delete state.asks[k];
  delete state.chats[id];
  for (const k of Object.keys(state.notes)) if (k.startsWith(id + '::')) delete state.notes[k];
  delete state.visited[id]; writeJSON('prvlar-visited', state.visited);
  delete state.lastStudied[id]; writeJSON('prvlar-last', state.lastStudied);
  persistNotes(); sessionStorage.removeItem(draftKey(id));
  if (state.doc === id) Object.assign(state, { doc: null, questions: null, result: null, review: null });
  state.notice = `Deleted ${docTitle(d)}.`;
  await refresh();
  if (['study', 'section', 'chat'].includes(state.view)) {
    const { go } = await import('../context.js');
    go('library', { keep: true });
  }
}

ui.hydrateTopicFigures = hydrateTopicFigures;
