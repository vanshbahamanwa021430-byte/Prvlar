// Handwriting recognition bridge: uses native ML Kit Digital Ink on Android, with optional OCR fallback.

export async function recognizeHandwriting(strokes, { nativePlugin, ocrFallback } = {}) {
  const valid = (Array.isArray(strokes) ? strokes : []).filter(
    s => s && s.toolType !== 'eraser' && Array.isArray(s.points) && s.points.length > 0
  );
  if (!valid.length) return '';

  const plugin = nativePlugin !== undefined
    ? nativePlugin
    : globalThis.Capacitor?.Plugins?.AtlasScanner;

  if (plugin && typeof plugin.recognizeInk === 'function') {
    try {
      const payload = valid.map(s => ({
        points: s.points.map((p, idx) => [
          Number(p[0]) || 0,
          Number(p[1]) || 0,
          p.length >= 4 && Number.isFinite(Number(p[3])) ? Number(p[3]) : idx * 12
        ])
      }));
      const res = await plugin.recognizeInk({ strokes: payload });
      const text = String(res?.text || '').trim();
      if (text) return text;
    } catch {
      // Fall through to OCR fallback when native recognition is unavailable or model isn't downloaded yet.
    }
  }

  if (typeof ocrFallback === 'function') {
    try {
      return String((await ocrFallback(valid)) || '').trim();
    } catch {
      return '';
    }
  }

  return '';
}
