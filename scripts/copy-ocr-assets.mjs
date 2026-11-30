// Copies Tesseract.js worker, WASM core and English language data into
// public/tesseract so OCR runs fully self-hosted (works offline, no CDN calls).
import { cpSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'tesseract');
mkdirSync(join(out, 'core'), { recursive: true });
mkdirSync(join(out, 'lang'), { recursive: true });

const nm = join(root, 'node_modules');
cpSync(join(nm, 'tesseract.js', 'dist', 'worker.min.js'), join(out, 'worker.min.js'));
const core = join(nm, 'tesseract.js-core');
for (const f of [
  'tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js',
  'tesseract-core-relaxedsimd-lstm.wasm.js',
  'tesseract-core-lstm.wasm', 'tesseract-core-simd-lstm.wasm',
  'tesseract-core-relaxedsimd-lstm.wasm',
]) {
  if (existsSync(join(core, f))) cpSync(join(core, f), join(out, 'core', f));
}
cpSync(
  join(nm, '@tesseract.js-data', 'eng', '4.0.0_best_int', 'eng.traineddata.gz'),
  join(out, 'lang', 'eng.traineddata.gz'),
);
console.log('[prooflens] OCR assets copied to public/tesseract');
