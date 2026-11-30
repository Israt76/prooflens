// Produces preserved privacy-audit logs (eval/results/privacy-audit/*):
//  1. fail-closed-run.jsonl  — every example (real OCR on images), no on-device model.
//  2. simulated-certified-scan-run.jsonl — SIMULATED certified scan that reports exactly
//     the labelled private strings (an oracle). It checks the redaction→payload path given a
//     correct scan; it is NOT a measurement of Chrome's model.
//  3. manual-approval-run.jsonl — every held payload approved with the exact bytes shown.
// SUMMARY.md lists each invariant and whether it held.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createWorker } from 'tesseract.js';
import { runPipeline, approveClaimInReport, type DeviceAI, type CloudClient } from '../src/core/pipeline';
import { buildCloudPrompt } from '../src/core/cloudProtocol';
import { payloadWireJson, type PrivacyAuditEvent } from '../src/core/audit';
import { leakedStrings, type Example } from '../src/eval/harness';
import { blocksToOcr } from '../src/ocr/convert';
import type { OcrResult, SanitizedPayload } from '../src/core/types';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'eval', 'results', 'privacy-audit');
mkdirSync(out, { recursive: true });
const ds = (JSON.parse(readFileSync(join(root, 'eval', 'dataset.json'), 'utf8')) as { examples: Example[] }).examples;
const require = createRequire(import.meta.url);
const worker = await createWorker('eng', 1, { langPath: dirname(require.resolve('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz')), gzip: true, cachePath: join(root, 'scratch', 'tess-cache') });
const ocrOf = async (ex: Example): Promise<OcrResult | undefined> => {
  if (!ex.image) return undefined;
  const buf = readFileSync(join(root, 'eval', ex.image));
  const { data } = await worker.recognize(buf, {}, { blocks: true });
  return blocksToOcr(data.blocks as never, buf.readUInt32BE(16), buf.readUInt32BE(20));
};
const wire = (): CloudClient & { prompts: string[] } => {
  const prompts: string[] = [];
  return { prompts, async verify(p: SanitizedPayload) { prompts.push(buildCloudPrompt(p)); return { verdict: 'UNVERIFIED', evidenceStrength: 'None', confidence: 0, explanation: 'audit run (no cloud call)', keyFacts: [], citations: [] }; } };
};
const oracle = (labels: string[]): DeviceAI => ({
  kind: 'on-device-ai', certifiesPrivacy: true,
  async detectPrivate(t) { return labels.filter((l) => t.includes(l)).map((l) => ({ text: l, type: 'PERSON' as const })); },
  async assess() { return []; },
});
const jsonl = (evs: PrivacyAuditEvent[]) => evs.map((e) => JSON.stringify(e)).join('\n') + '\n';
const checks: [string, boolean, string][] = [];

// 1. fail-closed
const ev1: PrivacyAuditEvent[] = [];
const c1 = wire();
const ocrCache = new Map<string, OcrResult | undefined>();
for (const ex of ds) {
  const ocr = await ocrOf(ex);
  ocrCache.set(ex.id, ocr);
  await runPipeline({ text: ex.text || undefined, ocr }, { online: true, cloud: c1, device: null, audit: (e) => ev1.push(e) });
}
writeFileSync(join(out, 'fail-closed-run.jsonl'), jsonl(ev1));
const sent1 = ev1.filter((e) => e.type === 'payload-sent').length;
checks.push(['Fail-closed: no payload is sent when the on-device scan is unavailable', sent1 === 0 && c1.prompts.length === 0, `${ds.length} inputs, ${sent1} payload-sent events, ${c1.prompts.length} prompts on the wire, ${ev1.filter((e) => e.type === 'payload-held').length} payloads held for optional review`]);
// Every string value in every event (numbers such as millisecond timestamps are metadata;
// a substring search over them produced a false positive: "9921" inside 1796059439921).
const strings = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(strings) : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : []);
const trail1 = strings(ev1).join('\u0000');
const rawInTrail = ds.flatMap((ex) => ex.private.filter((p) => trail1.includes(p)));
const fieldNames = new Set(ev1.flatMap((e) => Object.keys(e)));
checks.push(['Audit trail itself contains no labelled private value and no payload text', rawInTrail.length === 0 && !fieldNames.has('wire') && !fieldNames.has('rawFingerprint'), `${rawInTrail.length} found in string fields; fields kept: ${[...fieldNames].sort().join(', ')}`]);

// 2. simulated certified scan (oracle) — still NOTHING may be sent without approval
const ev2: PrivacyAuditEvent[] = [];
let heldLeaks = 0;
let heldCount = 0;
const c2 = wire();
const heldAll: { report: Awaited<ReturnType<typeof runPipeline>>; held: { claimId: string; payload: SanitizedPayload }[] }[] = [];
for (const ex of ds) {
  let held: { claimId: string; payload: SanitizedPayload }[] = [];
  const report = await runPipeline({ text: ex.text || undefined, ocr: ocrCache.get(ex.id) }, { online: true, cloud: c2, device: oracle(ex.private), audit: (e) => ev2.push(e), onReviewable: (h) => (held = h) });
  heldLeaks += leakedStrings(ex.private, held.map((h) => h.payload)).length;
  heldCount += held.length;
  heldAll.push({ report, held });
}
writeFileSync(join(out, 'simulated-certified-scan-run.jsonl'), jsonl(ev2));
const sent2 = ev2.filter((e) => e.type === 'payload-sent').length;
checks.push(['Even after a certified Firebase ONLY_ON_DEVICE scan, nothing is sent without explicit approval', sent2 === 0 && c2.prompts.length === 0, `${ds.length} inputs, ${heldCount} payloads held for approval, ${sent2} sent, ${c2.prompts.length} prompts on the wire`]);
const awaiting = ev2.filter((e): e is Extract<PrivacyAuditEvent, { type: 'payload-held' }> => e.type === 'payload-held' && e.reason === 'awaiting-approval');
const covered = awaiting.every((h) => ev2.some((e) => e.type === 'privacy-scan' && e.inputId === h.inputId && e.status === 'certified' && e.mode === 'Firebase AI Logic ONLY_ON_DEVICE' && e.scannedChars === e.totalChars));
const multi = ev2.filter((e) => e.type === 'privacy-scan' && e.chunks > 1).length;
checks.push(['Every payload offered for approval comes from an input whose ENTIRE text was scanned on device (chunked)', covered, `${awaiting.length} offered; ${multi} inputs needed more than one scan chunk`]);
checks.push(['Given a correct scan, no labelled private string appears in any payload offered for approval (SIMULATED oracle scan)', heldLeaks === 0, `${heldLeaks} leaked strings in ${heldCount} payloads`]);

// 3. approve every held payload with the exact bytes shown → wire must match
const ev3: PrivacyAuditEvent[] = [];
const c3 = wire();
let mismatches = 0;
let approved = 0;
for (const { report, held } of heldAll) {
  let r = report;
  for (const h of held) {
    const shown = payloadWireJson(h.payload);
    const before = c3.prompts.length;
    r = await approveClaimInReport(r, h.claimId, h.payload, c3, { approvedWire: shown, audit: (e) => ev3.push(e) });
    approved++;
    if (!c3.prompts[before]?.includes(shown)) mismatches++;
  }
}
let mismatchRejected = false;
const probe = heldAll.find((x) => x.held.length);
if (probe) {
  try { await approveClaimInReport(probe.report, probe.held[0].claimId, probe.held[0].payload, c3, { approvedWire: 'tampered' }); } catch { mismatchRejected = true; }
}
writeFileSync(join(out, 'manual-approval-run.jsonl'), jsonl(ev3));
checks.push(['Approved payload (shown to the user) is byte-identical to the JSON sent; tampered approvals are rejected; every send is logged as user-approved', mismatches === 0 && mismatchRejected && ev3.every((e) => e.type !== 'payload-sent' || e.trigger === 'user-approved'), `${approved} approvals, ${mismatches} mismatches`]);
await worker.terminate();

const md = `# Privacy audit — ${new Date().toISOString()}

Generated by \`npm run audit:privacy\` over all ${ds.length} dataset examples (real OCR on images).
Logs: \`fail-closed-run.jsonl\`, \`simulated-certified-scan-run.jsonl\` (an ORACLE stand-in for a correct scan — not a
measurement of Chrome's model), \`manual-approval-run.jsonl\`. Events contain statuses, routes, fingerprints and
sanitized payload text only.

| Invariant | Held | Detail |
|---|---|---|
${checks.map(([n, ok, d]) => `| ${n} | ${ok ? '✅ yes' : '❌ NO'} | ${d} |`).join('\n')}

Code-level guarantees covered by unit tests: raw-input models use \`InferenceMode.ONLY_ON_DEVICE\` and responses must report
\`InferenceSource.ON_DEVICE\` (\`tests/firebase-modes.test.ts\`); the cloud client only accepts guard-built payloads.
`;
writeFileSync(join(out, 'SUMMARY.md'), md);
writeFileSync(join(out, 'summary.json'), JSON.stringify({ generatedAt: new Date().toISOString(), examples: ds.length, checks: checks.map(([name, held, detail]) => ({ name, held, detail })) }, null, 2));
mkdirSync(join(root, 'public', 'eval'), { recursive: true });
writeFileSync(join(root, 'public', 'eval', 'privacy-audit.json'), JSON.stringify({ generatedAt: new Date().toISOString(), examples: ds.length, checks: checks.map(([name, held, detail]) => ({ name, held, detail })) }, null, 2));
console.log(md);
if (checks.some(([, ok]) => !ok)) process.exit(1);
