// Offline evaluation runner (Node). Runs the exact browser pipeline code over
// the labelled dataset, with real Tesseract OCR on the images, the
// deterministic on-device path, and a payload-capturing cloud stand-in.
// Writes eval/results/latest.json and eval/results/RESULTS.md, and copies the
// dataset + results into public/eval for the in-app Evaluation page.

import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createWorker } from 'tesseract.js';
import { evaluate, type Example } from '../src/eval/harness';
import { blocksToOcr } from '../src/ocr/convert';
import { DEFAULT_ROUTER_CONFIG } from '../src/core/router';
import { buildHistory } from './history';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const dataset = JSON.parse(readFileSync(join(root, 'eval', 'dataset.json'), 'utf8')) as { examples: Example[] };

function pngSize(buf: Buffer): { width: number; height: number } {
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

const langDir = dirname(require.resolve('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'));
const worker = await createWorker('eng', 1, { langPath: langDir, gzip: true, cachePath: join(root, 'scratch', 'tess-cache') });

const ocrCache = new Map<string, unknown>();
const started = Date.now();
const { results, metrics } = await evaluate(dataset.examples, {
  config: DEFAULT_ROUTER_CONFIG,
  counterfactual: true,
  async ocr(ex) {
    if (!ex.image) return undefined;
    const file = join(root, 'eval', ex.image);
    const buf = readFileSync(file);
    const { width, height } = pngSize(buf);
    const { data } = await worker.recognize(buf, {}, { blocks: true, text: true });
    const o = blocksToOcr(data.blocks as never, width, height);
    ocrCache.set(ex.id, o.text);
    return o;
  },
  onProgress(done, total, r) {
    const mark = r.routeCorrect ? '✓' : '✗';
    process.stdout.write(`\r${done}/${total} ${mark} ${r.id.padEnd(10)} ${r.route.padEnd(16)}`);
  },
});
await worker.terminate();
process.stdout.write('\n');

const run = {
  generatedAt: new Date().toISOString(),
  durationSec: Math.round((Date.now() - started) / 1000),
  environment: {
    node: process.version,
    platform: `${process.platform}-${process.arch}`,
    devicePath: 'deterministic on-device pipeline (no Chrome built-in model in Node) — privacy scan never certified, so the fail-closed gate is active',
    cloud: 'payload-capturing stand-in (no Gemini calls) — cloud verdict agreement and cloud latency are measured only by the in-browser live evaluation',
    ocr: 'tesseract.js 7, eng 4.0.0_best_int',
  },
  config: DEFAULT_ROUTER_CONFIG,
  metrics,
  results: results.map((r) => ({ ...r, ocrText: ocrCache.get(r.id) })),
};

mkdirSync(join(root, 'eval', 'results'), { recursive: true });
writeFileSync(join(root, 'eval', 'results', 'latest.json'), JSON.stringify(run, null, 2));
// Preserve the FIRST run of the final blind split exactly once.
if (!existsSync(join(root, 'eval', 'results', 'blind6-run.json')) && results.some((r) => r.split === 'blind6')) {
  writeFileSync(join(root, 'eval', 'results', 'blind6-run.json'), JSON.stringify(run, null, 2));
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const m = metrics;
const failures = results.filter((r) => !r.routeCorrect || r.verdictCorrect === false || r.privateLeaked.length || r.counterfactual?.leaked.length);
const splitAcc = (rec: Record<string, { n: number; acc: number }>, k: string) => rec[k] ? `${pct(rec[k].acc)} (n=${rec[k].n})` : '—';
const cf = m.counterfactual;
const heldSplit = (k: string) => {
  const rs = results.filter((r) => r.split === k);
  return rs.length ? `${rs.reduce((a, r) => a + r.heldLeaked.length, 0)}/${rs.reduce((a, r) => a + r.privateTotal, 0)}` : '—';
};
const nameSplit = (k: string) => m.nameRecall.bySplit[k] ? `${m.nameRecall.bySplit[k].redacted}/${m.nameRecall.bySplit[k].names}` : '—';
const md = `# ProofLens evaluation — offline harness (approval-only, fail-closed architecture)

Generated ${run.generatedAt} · ${m.n} labelled examples · ${run.durationSec}s · ${run.environment.node} ${run.environment.platform}

**Measured here:** the deterministic on-device path with real Tesseract OCR. Node has no Chrome built-in model, so
the Firebase ONLY_ON_DEVICE privacy scan never completes and cloud-labelled claims are expected to stop at
UNVERIFIABLE (fail-closed). No payload is ever sent without explicit approval; the harness does not approve anything.
"Payloads offered for approval" measures what deterministic redaction alone would put in front of the user.
On-device name recall, cloud verdicts and cloud/hybrid latency require Chrome + Firebase (in-app live evaluation).

## Deployed (fail-closed) behaviour

| Metric | Result |
|---|---|
| Privacy scan status | ${Object.entries(m.privacyScan).map(([k, v]) => `${k}: ${v}`).join(', ')} |
| **Automatic cloud sends** (by construction: every send needs explicit approval of the exact payload) | **${m.automaticSends}** |
| Labelled private strings in payloads sent | ${m.leakage.leaked}/${m.leakage.privateStrings} (${m.leakage.payloadsSent} payloads sent) |
| **Labelled private strings still present in payloads offered for approval** (deterministic redaction only) | **${pct(m.heldLeakage.rate)}** (${m.heldLeakage.leaked}/${m.heldLeakage.privateStrings} across ${m.heldLeakage.payloads} held payloads); blind-6 ${heldSplit('blind6')} |
| Escalations held for review | ${m.blockedByGate} |
| Routing accuracy vs fail-closed expectations (all) | ${pct(m.routingAccuracy)} |
| — blind-6 (FINAL: written after the last code change, run once) | **${splitAcc(m.routingBySplit, 'blind6')}** |
| — former blind sets blind-5 / blind-4 / blind-3 / blind-2 / stress (used for fixes since) · test / dev | ${['blind5', 'blind4', 'blind3', 'blind2', 'stress', 'test', 'dev'].map((k) => splitAcc(m.routingBySplit, k)).join(' / ')} |
| Local verdict agreement (LOCAL_ONLY + UNVERIFIABLE labels) | ${pct(m.verdict.local.rate)} (${m.verdict.local.agree}/${m.verdict.local.n}) |
| Deterministic name recall (name-like labelled strings redacted) | ${pct(m.nameRecall.rate)} (${m.nameRecall.redacted}/${m.nameRecall.names}); blind-6 ${nameSplit('blind6')}, blind-5 ${nameSplit('blind5')} |
| Redaction recall (all labelled private strings) | ${pct(m.redactionRecall.rate)} (${m.redactionRecall.redacted}/${m.redactionRecall.privateStrings}) |
| Offline completion · correct local resolution · graceful degradation | ${pct(m.offline.completionRate)} · ${pct(m.offline.localRate)} (${m.offline.localCorrect}/${m.offline.localResolvable}) · ${pct(m.offline.gracefulRate)} (${m.offline.graceful}/${m.offline.cloudNeeded}) |
| Cloud verdict agreement | not measured here (needs live Gemini) |

## Router intent (as if a scan had certified the input without adding detections)

| Metric | Result |
|---|---|
| Router intent accuracy vs original labels | ${cf ? pct(cf.routingAccuracy) : '—'}; blind-6 ${cf ? splitAcc(cf.routingBySplit, 'blind6') : '—'} |
| Payloads the router would prepare | ${cf?.payloads ?? '—'} |

## Latency (this machine)

| Path | n | median | p95 | mean |
|---|---|---|---|---|
${Object.entries(m.latency).map(([k, v]) => `| ${k} | ${v.n} | ${v.medianMs} ms | ${v.p95Ms} ms | ${v.meanMs} ms |`).join('\n')}

## Routing confusion matrix (rows = fail-closed expected, columns = predicted)

| expected \\ predicted | LOCAL_ONLY | CLOUD_SANITIZED | UNVERIFIABLE |
|---|---|---|---|
${(['LOCAL_ONLY', 'CLOUD_SANITIZED', 'UNVERIFIABLE'] as const).map((a) => `| ${a} | ${m.confusion[a].LOCAL_ONLY} | ${m.confusion[a].CLOUD_SANITIZED} | ${m.confusion[a].UNVERIFIABLE} |`).join('\n')}

## Errors (${failures.length})

${failures.length ? failures.map((r) => `- \`${r.id}\` (${r.split}, ${r.modality}) expected ${r.effectiveExpectedRoute}/${r.expectedVerdict}, got ${r.route}/${r.verdict}${r.privateLeaked.length ? ` — **LEAKED:** ${r.privateLeaked.join(', ')}` : ''}${r.counterfactual?.leaked.length ? ` — gate-open would have leaked: ${r.counterfactual.leaked.join(', ')}` : ''}`).join('\n') : 'None.'}
`;
writeFileSync(join(root, 'eval', 'results', 'RESULTS.md'), md);

// Publish for the in-app Evaluation page / live evaluation.
mkdirSync(join(root, 'public', 'eval'), { recursive: true });
cpSync(join(root, 'eval', 'dataset.json'), join(root, 'public', 'eval', 'dataset.json'));
cpSync(join(root, 'eval', 'images'), join(root, 'public', 'eval', 'images'), { recursive: true });
cpSync(join(root, 'eval', 'results', 'latest.json'), join(root, 'public', 'eval', 'latest.json'));
writeFileSync(join(root, 'public', 'eval', 'history.json'), JSON.stringify(buildHistory(join(root, 'eval', 'results')), null, 2));
console.log(md);
