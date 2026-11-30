// Converts Tesseract.js block output into ProofLens' OcrResult, with
// character offsets so detected PII spans can be mapped back onto pixels.

import type { OcrResult, OcrWord } from '../core/types';

interface TWord { text: string; bbox: { x0: number; y0: number; x1: number; y1: number }; confidence?: number }
interface TLine { words: TWord[] }
interface TPara { lines: TLine[] }
interface TBlock { paragraphs: TPara[] }

export function blocksToOcr(blocks: TBlock[] | null | undefined, width: number, height: number, minConfidence = 30): OcrResult {
  const words: OcrWord[] = [];
  const lines: string[] = [];
  let offset = 0;
  for (const b of blocks ?? []) {
    for (const p of b.paragraphs ?? []) {
      for (const l of p.lines ?? []) {
        const ws = (l.words ?? []).filter((w) => w.text.trim() && (w.confidence ?? 100) >= minConfidence);
        if (!ws.length) continue;
        let line = '';
        for (const w of ws) {
          if (line) line += ' ';
          const start = offset + line.length;
          line += w.text;
          words.push({ text: w.text, bbox: w.bbox, start, end: start + w.text.length });
        }
        lines.push(line);
        offset += line.length + 1;
      }
    }
  }
  return { text: lines.join('\n'), words, width, height };
}
