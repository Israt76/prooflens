// Self-hosted Tesseract.js OCR. Worker, WASM core and language data are served
// from /tesseract (copied at build time) — no CDN requests, works offline, and
// the image never leaves the browser.

import { createWorker, type Worker } from 'tesseract.js';
import type { OcrResult } from '../core/types';
import { blocksToOcr } from './convert';

let workerP: Promise<Worker> | null = null;

function base(): string {
  return new URL(import.meta.env.BASE_URL + 'tesseract/', location.href).href;
}

function getWorker(onProgress?: (p: number) => void): Promise<Worker> {
  if (!workerP) {
    workerP = createWorker('eng', 1, {
      workerPath: base() + 'worker.min.js',
      corePath: base() + 'core',
      langPath: base() + 'lang',
      gzip: true,
      logger: (m: { status: string; progress: number }) => {
        if (m.status === 'recognizing text') onProgress?.(m.progress);
      },
    });
  }
  return workerP;
}

export async function loadImage(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

export async function runOcr(img: HTMLImageElement, onProgress?: (p: number) => void): Promise<OcrResult> {
  const worker = await getWorker(onProgress);
  // Upscale small screenshots: Tesseract is much more accurate at ~2x.
  const scale = img.naturalWidth < 1200 ? 2 : 1;
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth * scale;
  canvas.height = img.naturalHeight * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const { data } = await worker.recognize(canvas, {}, { blocks: true, text: true });
  const ocr = blocksToOcr(data.blocks as never, canvas.width, canvas.height);
  // Return geometry in original image coordinates.
  if (scale !== 1) {
    for (const w of ocr.words) {
      w.bbox = { x0: w.bbox.x0 / scale, y0: w.bbox.y0 / scale, x1: w.bbox.x1 / scale, y1: w.bbox.y1 / scale };
    }
    ocr.width = img.naturalWidth;
    ocr.height = img.naturalHeight;
  }
  return ocr;
}
