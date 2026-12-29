// Two-layer wet/dry <canvas> handwriting engine for Study Notes.
// Supports stylus pressure + getCoalescedEvents(), palm rejection with finger-draw toggle,
// pen / highlighter / stroke-eraser / pixel-eraser, undo/redo, color palette, paper styles,
// resize handle, and background + on-demand "Convert to Text".
import { strokeOutlinePoints, drawOutlineToCanvas, eraseIntersectingStrokes } from './freehand.js';
import { PAPER_STYLES } from './model.js';

export const INK_COLORS = ['#111827', '#1D4ED8', '#DC2626', '#059669', '#7C3AED', '#D97706'];
export const HIGHLIGHTER_COLORS = ['#FACC15', '#4ADE80', '#60A5FA', '#F472B6', '#FB923C'];
const MAX_HISTORY = 50;

function cloneStrokes(strokes) {
  return (Array.isArray(strokes) ? strokes : []).map(s => ({
    ...s,
    points: Array.isArray(s.points) ? s.points.map(p => [...p]) : []
  }));
}

function makeStrokeId() {
  if (globalThis.crypto?.randomUUID) return `st-${globalThis.crypto.randomUUID()}`;
  return `st-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function setupCanvasScale(canvas, width, height) {
  const dpr = Math.max(1, Math.min(3, globalThis.devicePixelRatio || 1));
  const targetW = Math.max(1, Math.round(width * dpr));
  const targetH = Math.max(1, Math.round(height * dpr));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

function renderStrokes(ctx, width, height, strokes) {
  ctx.clearRect(0, 0, width, height);
  for (const stroke of strokes || []) {
    const outline = strokeOutlinePoints(stroke);
    drawOutlineToCanvas(ctx, outline, stroke.color, stroke.toolType);
  }
}

export function mountHandwritingCanvases(rootEl, { getNote, onCommit, onConvertText } = {}) {
  if (!rootEl || typeof rootEl.querySelectorAll !== 'function') return () => {};

  const cleanups = [];
  const blocks = rootEl.querySelectorAll('[data-hw-block]');

  for (const el of blocks) {
    const blockId = el.getAttribute('data-hw-block');
    const stage = el.querySelector('[data-hw-stage]') || el;
    const dryCanvas = el.querySelector('[data-hw-dry]');
    const wetCanvas = el.querySelector('[data-hw-wet]');
    if (!blockId || !dryCanvas || !wetCanvas) continue;

    const getBlock = () => {
      const note = typeof getNote === 'function' ? getNote() : null;
      return note?.blocks?.find(b => b && b.id === blockId && b.type === 'handwriting') || null;
    };

    const state = {
      tool: 'pen',
      color: INK_COLORS[0],
      highlighterColor: HIGHLIGHTER_COLORS[0],
      width: 4.5,
      allowFinger: false,
      drawing: false,
      pointerId: null,
      activeStroke: null,
      eraserPoints: [],
      undoStack: [],
      redoStack: [],
      cssW: Math.max(200, Math.floor(stage.clientWidth || 640)),
      cssH: Math.max(120, Number(getBlock()?.canvasHeight) || 360)
    };

    let autoOcrTimer = null;

    const syncPaper = paper => {
      const p = PAPER_STYLES.includes(paper) ? paper : 'ruled';
      stage.setAttribute('data-paper', p);
    };

    const redrawDry = () => {
      const block = getBlock();
      if (!block) return;
      state.cssW = Math.max(200, Math.floor(stage.clientWidth || state.cssW));
      state.cssH = Math.max(120, Math.round(Number(block.canvasHeight) || state.cssH));
      stage.style.height = `${state.cssH}px`;
      syncPaper(block.paper);
      const dryCtx = setupCanvasScale(dryCanvas, state.cssW, state.cssH);
      setupCanvasScale(wetCanvas, state.cssW, state.cssH);
      renderStrokes(dryCtx, state.cssW, state.cssH, block.strokes);
    };

    const updateHistoryButtons = () => {
      const undoBtn = el.querySelector('[data-hw-action="undo"]');
      const redoBtn = el.querySelector('[data-hw-action="redo"]');
      if (undoBtn) undoBtn.disabled = state.undoStack.length === 0;
      if (redoBtn) redoBtn.disabled = state.redoStack.length === 0;
    };

    const pushUndo = strokes => {
      state.undoStack.push(cloneStrokes(strokes));
      if (state.undoStack.length > MAX_HISTORY) state.undoStack.shift();
      state.redoStack = [];
      updateHistoryButtons();
    };

    const commitBlock = patch => {
      if (typeof onCommit === 'function') onCommit(blockId, patch);
      redrawDry();
    };

    const scheduleAutoOcr = () => {
      if (typeof onConvertText !== 'function') return;
      clearTimeout(autoOcrTimer);
      autoOcrTimer = setTimeout(() => {
        const block = getBlock();
        if (block && block.strokes?.length) onConvertText(blockId, block.strokes, { auto: true });
      }, 2500);
    };

    const toLocalPoint = e => {
      const rect = wetCanvas.getBoundingClientRect();
      const x = Math.round((e.clientX - rect.left) * 100) / 100;
      const y = Math.round((e.clientY - rect.top) * 100) / 100;
      const isPen = e.pointerType === 'pen';
      const p = isPen && Number.isFinite(e.pressure) && e.pressure > 0 ? e.pressure : 0.5;
      return [x, y, p, Date.now()];
    };

    const drawWet = () => {
      const wetCtx = wetCanvas.getContext('2d');
      wetCtx.clearRect(0, 0, state.cssW, state.cssH);
      if (state.activeStroke) {
        const outline = strokeOutlinePoints(state.activeStroke);
        if (state.activeStroke.toolType === 'eraser') {
          if (outline.length) {
            wetCtx.save();
            wetCtx.globalCompositeOperation = 'source-over';
            wetCtx.fillStyle = 'rgba(255, 255, 255, 0.72)';
            wetCtx.strokeStyle = 'rgba(100, 116, 139, 0.65)';
            wetCtx.lineWidth = 1.25;
            wetCtx.beginPath();
            if (outline.length === 1) {
              wetCtx.arc(outline[0][0], outline[0][1], Math.max(2, state.activeStroke.strokeWidth * 1.25), 0, Math.PI * 2);
            } else {
              const len = outline.length;
              wetCtx.moveTo(outline[0][0], outline[0][1]);
              for (let i = 0; i < len; i++) {
                const p0 = outline[i];
                const p1 = outline[(i + 1) % len];
                wetCtx.quadraticCurveTo(p0[0], p0[1], (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2);
              }
              wetCtx.closePath();
            }
            wetCtx.fill();
            wetCtx.stroke();
            const pts = state.activeStroke.points;
            if (pts.length) {
              const last = pts[pts.length - 1];
              wetCtx.setLineDash([3, 3]);
              wetCtx.beginPath();
              wetCtx.arc(last[0], last[1], Math.max(3, state.activeStroke.strokeWidth * 1.25), 0, Math.PI * 2);
              wetCtx.stroke();
            }
            wetCtx.restore();
          }
        } else {
          drawOutlineToCanvas(wetCtx, outline, state.activeStroke.color, state.activeStroke.toolType);
        }
      } else if (state.tool === 'stroke-eraser' && state.eraserPoints.length > 0) {
        const last = state.eraserPoints[state.eraserPoints.length - 1];
        wetCtx.save();
        wetCtx.strokeStyle = 'rgba(229, 72, 77, 0.75)';
        wetCtx.fillStyle = 'rgba(229, 72, 77, 0.14)';
        wetCtx.lineWidth = 1.5;
        wetCtx.beginPath();
        wetCtx.arc(last[0], last[1], 11, 0, Math.PI * 2);
        wetCtx.fill();
        wetCtx.stroke();
        wetCtx.restore();
      }
    };

    let rafPending = false;
    const requestWetDraw = () => {
      if (rafPending) return;
      rafPending = true;
      requestAnimationFrame(() => {
        rafPending = false;
        drawWet();
      });
    };

    const onPointerDown = e => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      // Palm rejection: ignore finger/touch unless user explicitly enabled finger drawing.
      if (e.pointerType === 'touch' && !state.allowFinger) return;
      const block = getBlock();
      if (!block) return;

      e.preventDefault();
      state.drawing = true;
      state.pointerId = e.pointerId;
      try { wetCanvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }

      const pt = toLocalPoint(e);
      if (state.tool === 'stroke-eraser') {
        state.eraserPoints = [pt];
        state.activeStroke = null;
        requestWetDraw();
        return;
      }

      const isHighlighter = state.tool === 'highlighter';
      const isPixelEraser = state.tool === 'pixel-eraser';
      state.activeStroke = {
        id: makeStrokeId(),
        color: isHighlighter ? state.highlighterColor : state.color,
        strokeWidth: state.width,
        toolType: isPixelEraser ? 'eraser' : (isHighlighter ? 'highlighter' : 'pen'),
        hasPressure: e.pointerType === 'pen',
        points: [pt]
      };
      requestWetDraw();
    };

    const onPointerMove = e => {
      if (!state.drawing || e.pointerId !== state.pointerId) return;
      e.preventDefault();
      const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
      const list = events && events.length ? events : [e];
      for (const ev of list) {
        const pt = toLocalPoint(ev);
        if (state.tool === 'stroke-eraser') state.eraserPoints.push(pt);
        else if (state.activeStroke) state.activeStroke.points.push(pt);
      }
      requestWetDraw();
    };

    const finishPointer = e => {
      if (!state.drawing || (e && e.pointerId !== state.pointerId)) return;
      state.drawing = false;
      try { wetCanvas.releasePointerCapture(state.pointerId); } catch { /* ignore */ }
      state.pointerId = null;

      const block = getBlock();
      const wetCtx = wetCanvas.getContext('2d');
      wetCtx.clearRect(0, 0, state.cssW, state.cssH);

      if (block) {
        if (state.tool === 'stroke-eraser' && state.eraserPoints.length) {
          const res = eraseIntersectingStrokes(block.strokes, state.eraserPoints, 11);
          if (res.removed > 0) {
            pushUndo(block.strokes);
            commitBlock({ strokes: res.strokes });
            scheduleAutoOcr();
          }
        } else if (state.activeStroke && state.activeStroke.points.length) {
          pushUndo(block.strokes);
          const nextStrokes = [...(block.strokes || []), state.activeStroke];
          commitBlock({ strokes: nextStrokes });
          scheduleAutoOcr();
        }
      }
      state.activeStroke = null;
      state.eraserPoints = [];
    };

    wetCanvas.addEventListener('pointerdown', onPointerDown);
    wetCanvas.addEventListener('pointermove', onPointerMove);
    wetCanvas.addEventListener('pointerup', finishPointer);
    wetCanvas.addEventListener('pointercancel', finishPointer);

    // Toolbar controls
    const onClick = e => {
      const target = e.target.closest('[data-hw-tool], [data-hw-color], [data-hw-paper], [data-hw-action], [data-hw-width]');
      if (!target || !el.contains(target)) return;
      const block = getBlock();

      const tool = target.getAttribute('data-hw-tool');
      if (tool) {
        state.tool = tool;
        el.querySelectorAll('[data-hw-tool]').forEach(btn => btn.classList.toggle('is-active', btn === target));
        wetCanvas.setAttribute('data-tool', tool);
        return;
      }

      const color = target.getAttribute('data-hw-color');
      if (color) {
        if (state.tool === 'highlighter') state.highlighterColor = color;
        else state.color = color;
        el.querySelectorAll('[data-hw-color]').forEach(btn => btn.classList.toggle('is-active', btn === target));
        return;
      }

      const widthVal = target.getAttribute('data-hw-width');
      if (widthVal) {
        state.width = Math.max(1.5, Math.min(24, Number(widthVal) || 4.5));
        el.querySelectorAll('[data-hw-width]').forEach(btn => btn.classList.toggle('is-active', btn === target));
        return;
      }

      const paper = target.getAttribute('data-hw-paper');
      if (paper && block) {
        el.querySelectorAll('[data-hw-paper]').forEach(btn => btn.classList.toggle('is-active', btn === target));
        commitBlock({ paper });
        return;
      }

      const action = target.getAttribute('data-hw-action');
      if (action === 'undo' && block && state.undoStack.length) {
        state.redoStack.push(cloneStrokes(block.strokes));
        const prev = state.undoStack.pop();
        updateHistoryButtons();
        commitBlock({ strokes: prev });
      } else if (action === 'redo' && block && state.redoStack.length) {
        state.undoStack.push(cloneStrokes(block.strokes));
        const next = state.redoStack.pop();
        updateHistoryButtons();
        commitBlock({ strokes: next });
      } else if (action === 'finger') {
        state.allowFinger = !state.allowFinger;
        target.classList.toggle('is-active', state.allowFinger);
        target.setAttribute('aria-pressed', String(state.allowFinger));
      } else if (action === 'clear' && block && block.strokes?.length) {
        pushUndo(block.strokes);
        commitBlock({ strokes: [], recognizedText: '' });
      } else if (action === 'convert' && block && typeof onConvertText === 'function') {
        onConvertText(blockId, block.strokes || [], { auto: false });
      }
    };
    el.addEventListener('click', onClick);

    // Resize handle to extend/shrink canvas height
    const resizeHandle = el.querySelector('[data-hw-resize]');
    let resizeStartY = 0;
    let resizeStartH = 0;
    let resizing = false;

    const onResizeDown = e => {
      e.preventDefault();
      resizing = true;
      resizeStartY = e.clientY;
      resizeStartH = state.cssH;
      try { resizeHandle.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    };
    const onResizeMove = e => {
      if (!resizing) return;
      const nextH = Math.max(180, Math.min(2400, Math.round(resizeStartH + (e.clientY - resizeStartY))));
      stage.style.height = `${nextH}px`;
      state.cssH = nextH;
    };
    const onResizeUp = e => {
      if (!resizing) return;
      resizing = false;
      try { resizeHandle.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      commitBlock({ canvasHeight: state.cssH });
    };
    if (resizeHandle) {
      resizeHandle.addEventListener('pointerdown', onResizeDown);
      resizeHandle.addEventListener('pointermove', onResizeMove);
      resizeHandle.addEventListener('pointerup', onResizeUp);
      resizeHandle.addEventListener('pointercancel', onResizeUp);
    }

    let ro = null;
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(() => {
        if (!resizing) redrawDry();
      });
      ro.observe(stage);
    }

    updateHistoryButtons();
    redrawDry();

    cleanups.push(() => {
      clearTimeout(autoOcrTimer);
      if (ro) ro.disconnect();
      wetCanvas.removeEventListener('pointerdown', onPointerDown);
      wetCanvas.removeEventListener('pointermove', onPointerMove);
      wetCanvas.removeEventListener('pointerup', finishPointer);
      wetCanvas.removeEventListener('pointercancel', finishPointer);
      el.removeEventListener('click', onClick);
      if (resizeHandle) {
        resizeHandle.removeEventListener('pointerdown', onResizeDown);
        resizeHandle.removeEventListener('pointermove', onResizeMove);
        resizeHandle.removeEventListener('pointerup', onResizeUp);
        resizeHandle.removeEventListener('pointercancel', onResizeUp);
      }
    });
  }

  return () => {
    for (const fn of cleanups) fn();
  };
}
