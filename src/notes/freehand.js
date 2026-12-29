// Variable-width freehand stroke rendering (via perfect-freehand) and geometry hit-testing for stroke erasing.
import { getStroke } from 'perfect-freehand';

function finitePts(points) {
  if (!Array.isArray(points)) return [];
  const out = [];
  for (const p of points) {
    if (!Array.isArray(p) || p.length < 2) continue;
    const x = Number(p[0]), y = Number(p[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const pressure = p.length >= 3 && Number.isFinite(Number(p[2])) ? Number(p[2]) : 0.5;
    out.push([x, y, pressure]);
  }
  return out;
}

export function strokeOutlinePoints(stroke) {
  if (!stroke || typeof stroke !== 'object') return [];
  const pts = finitePts(stroke.points);
  if (!pts.length) return [];

  const isHighlighter = stroke.toolType === 'highlighter';
  const isEraser = stroke.toolType === 'eraser';
  const baseWidth = Math.max(1, Number(stroke.strokeWidth) || 4.5);

  const options = isHighlighter
    ? {
      size: baseWidth * 3.2,
      thinning: 0.05,
      smoothing: 0.5,
      streamline: 0.45,
      simulatePressure: false,
      last: true
    }
    : isEraser
      ? {
        size: baseWidth * 2.5,
        thinning: 0,
        smoothing: 0.4,
        streamline: 0.4,
        simulatePressure: false,
        last: true
      }
      : {
        size: baseWidth,
        thinning: 0.55,
        smoothing: 0.5,
        streamline: 0.5,
        simulatePressure: !stroke.hasPressure,
        last: true
      };

  const outline = getStroke(pts, options);
  return outline.filter(p => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]));
}

export function svgPathFromOutline(outline) {
  if (!Array.isArray(outline) || !outline.length) return '';
  if (outline.length === 1) {
    const [x, y] = outline[0];
    return `M ${x.toFixed(2)} ${y.toFixed(2)} Z`;
  }
  const len = outline.length;
  const parts = [`M ${outline[0][0].toFixed(2)} ${outline[0][1].toFixed(2)} Q`];
  for (let i = 0; i < len; i++) {
    const p0 = outline[i];
    const p1 = outline[(i + 1) % len];
    const mx = (p0[0] + p1[0]) / 2;
    const my = (p0[1] + p1[1]) / 2;
    parts.push(`${p0[0].toFixed(2)} ${p0[1].toFixed(2)} ${mx.toFixed(2)} ${my.toFixed(2)}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

function pointToSegmentDistSq(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    const ex = px - x1;
    const ey = py - y1;
    return ex * ex + ey * ey;
  }
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  const ex = px - cx;
  const ey = py - cy;
  return ex * ex + ey * ey;
}

function segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
  const orient = (px, py, qx, qy, rx, ry) => (qy - py) * (rx - qx) - (qx - px) * (ry - qy);
  const o1 = orient(ax, ay, bx, by, cx, cy);
  const o2 = orient(ax, ay, bx, by, dx, dy);
  const o3 = orient(cx, cy, dx, dy, ax, ay);
  const o4 = orient(cx, cy, dx, dy, bx, by);
  return (o1 > 0) !== (o2 > 0) && (o3 > 0) !== (o4 > 0);
}

export function hitTestStroke(stroke, x, y, radius = 8) {
  if (!stroke || !Number.isFinite(x) || !Number.isFinite(y)) return false;
  const pts = finitePts(stroke.points);
  if (!pts.length) return false;

  const baseWidth = Math.max(1, Number(stroke.strokeWidth) || 4.5);
  const halfWidth = stroke.toolType === 'highlighter' ? baseWidth * 1.6 : baseWidth * 0.5;
  const effRadius = Math.max(0, Number(radius) || 0) + halfWidth;
  const rSq = effRadius * effRadius;

  if (pts.length === 1) {
    const dx = x - pts[0][0];
    const dy = y - pts[0][1];
    return dx * dx + dy * dy <= rSq;
  }

  for (let i = 0; i < pts.length - 1; i++) {
    const p1 = pts[i], p2 = pts[i + 1];
    if (pointToSegmentDistSq(x, y, p1[0], p1[1], p2[0], p2[1]) <= rSq) return true;
  }
  return false;
}

function strokeHitsEraserSegment(stroke, ex1, ey1, ex2, ey2, radius) {
  if (hitTestStroke(stroke, ex1, ey1, radius) || hitTestStroke(stroke, ex2, ey2, radius)) return true;
  const pts = finitePts(stroke.points);
  if (pts.length === 1) {
    const baseWidth = Math.max(1, Number(stroke.strokeWidth) || 4.5);
    const eff = Math.max(0, Number(radius) || 0) + baseWidth * 0.5;
    return pointToSegmentDistSq(pts[0][0], pts[0][1], ex1, ey1, ex2, ey2) <= eff * eff;
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const p1 = pts[i], p2 = pts[i + 1];
    if (segmentsIntersect(p1[0], p1[1], p2[0], p2[1], ex1, ey1, ex2, ey2)) return true;
  }
  return false;
}

export function eraseIntersectingStrokes(strokes, eraserPoints, radius = 10) {
  const list = Array.isArray(strokes) ? strokes : [];
  const ePts = finitePts(eraserPoints);
  if (!list.length || !ePts.length) return { strokes: [...list], removed: 0 };

  const kept = [];
  let removed = 0;
  for (const stroke of list) {
    // Keep pixel-eraser mask strokes so the stroke-eraser cannot resurrect previously erased ink.
    if (stroke && stroke.toolType === 'eraser') {
      kept.push(stroke);
      continue;
    }
    let hit = false;
    if (ePts.length === 1) {
      hit = hitTestStroke(stroke, ePts[0][0], ePts[0][1], radius);
    } else {
      for (let i = 0; i < ePts.length - 1; i++) {
        if (strokeHitsEraserSegment(stroke, ePts[i][0], ePts[i][1], ePts[i + 1][0], ePts[i + 1][1], radius)) {
          hit = true;
          break;
        }
      }
    }
    if (hit) removed++;
    else kept.push(stroke);
  }
  return { strokes: kept, removed };
}

export function drawOutlineToCanvas(ctx, outline, color, toolType = 'pen') {
  if (!ctx || !Array.isArray(outline) || !outline.length) return;
  ctx.save();
  if (toolType === 'eraser') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#000000';
  } else if (toolType === 'highlighter') {
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = 0.36;
    ctx.fillStyle = color || '#FACC15';
  } else {
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = color || '#111827';
  }

  ctx.beginPath();
  if (outline.length === 1) {
    ctx.arc(outline[0][0], outline[0][1], 1.5, 0, Math.PI * 2);
  } else {
    const len = outline.length;
    ctx.moveTo(outline[0][0], outline[0][1]);
    for (let i = 0; i < len; i++) {
      const p0 = outline[i];
      const p1 = outline[(i + 1) % len];
      const mx = (p0[0] + p1[0]) / 2;
      const my = (p0[1] + p1[1]) / 2;
      ctx.quadraticCurveTo(p0[0], p0[1], mx, my);
    }
    ctx.closePath();
  }
  ctx.fill();
  ctx.restore();
}
