// Draws the redacted screenshot on a canvas: every OCR word overlapping a
// private span is covered with an opaque box + placeholder label.

import type { OcrResult, PiiSpan } from '../core/types';

export interface ImageRedactionBox {
  x: number; y: number; w: number; h: number; label: string;
}

export function redactionBoxes(ocr: OcrResult, spans: PiiSpan[], ocrOffset: number, placeholderOf: (s: PiiSpan) => string): ImageRedactionBox[] {
  if (ocrOffset < 0) return [];
  const boxes: ImageRedactionBox[] = [];
  for (const s of spans) {
    const a = s.start - ocrOffset;
    const b = s.end - ocrOffset;
    const hit = ocr.words.filter((w) => w.end > a && w.start < b);
    // group words on the same line into one box
    const lines = new Map<number, typeof hit>();
    for (const w of hit) {
      const key = Math.round(w.bbox.y0 / 8);
      lines.set(key, [...(lines.get(key) ?? []), w]);
    }
    for (const ws of lines.values()) {
      const x0 = Math.min(...ws.map((w) => w.bbox.x0));
      const y0 = Math.min(...ws.map((w) => w.bbox.y0));
      const x1 = Math.max(...ws.map((w) => w.bbox.x1));
      const y1 = Math.max(...ws.map((w) => w.bbox.y1));
      boxes.push({ x: x0 - 3, y: y0 - 3, w: x1 - x0 + 6, h: y1 - y0 + 6, label: placeholderOf(s) });
    }
  }
  return boxes;
}

export function drawRedacted(img: HTMLImageElement, boxes: ImageRedactionBox[]): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  for (const b of boxes) {
    ctx.fillStyle = '#0b1020';
    ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.fillStyle = '#7cf0c5';
    const size = Math.max(9, Math.min(14, b.h * 0.6));
    ctx.font = `600 ${size}px "JetBrains Mono", monospace`;
    ctx.textBaseline = 'middle';
    ctx.save();
    ctx.beginPath();
    ctx.rect(b.x, b.y, b.w, b.h);
    ctx.clip();
    ctx.fillText(b.label, b.x + 4, b.y + b.h / 2);
    ctx.restore();
  }
  return c;
}
