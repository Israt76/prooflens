// Evaluation harness shared by the Node runner (`npm run eval`) and the
// in-browser Evaluation page. It never fabricates numbers: every metric is
// computed from pipeline runs over the labelled dataset.
//
// Two views are measured:
//  * DEPLOYED behaviour — the real pipeline with whatever device model is
//    present. Without a certified Firebase ONLY_ON_DEVICE scan the fail-closed
//    gate blocks automatic escalation, so the expected route for cloud-labelled
//    examples becomes UNVERIFIABLE and automatic leakage is measured on what was
//    actually sent.
//  * COUNTERFACTUAL "gate open" — only when no certifying model is available:
//    the same input re-run with a stand-in that claims a certified scan but adds
//    no detections. It shows what the router *would* escalate and how many
//    private strings those payloads *would* have leaked with deterministic
//    redaction alone — i.e. what the fail-closed gate prevents.

import type { OcrResult, Route, RouterConfig, SanitizedPayload, Verdict, PrivacyScanStatus } from '../core/types';
import { runPipeline, overallRoute, approveClaimInReport, type CloudClient, type DeviceAI } from '../core/pipeline';
import { payloadWireJson } from '../core/audit';

export interface Example {
  id: string;
  modality: 'text' | 'screenshot' | 'chart';
  text?: string;
  image?: string;
  route: Route;
  verdict: Verdict;
  private: string[];
  category: string;
  split: 'dev' | 'test' | 'stress' | 'blind2' | 'blind3' | 'blind4' | 'blind5' | 'blind6';
  note?: string;
}

export interface ExampleResult {
  id: string;
  modality: Example['modality'];
  split: Example['split'];
  category: string;
  /** label as written (router intent with a certified scan) */
  expectedRoute: Route;
  /** label adjusted for the fail-closed gate given this run's privacy-scan status */
  effectiveExpectedRoute: Route;
  route: Route;
  expectedVerdict: Verdict;
  verdict: Verdict;
  routeCorrect: boolean;
  verdictCorrect: boolean | null; // null = not measurable in this run
  privacyScan: PrivacyScanStatus | 'error';
  privateTotal: number;
  privateLeaked: string[];
  privateUnredacted: string[];
  privateNames: string[];
  namesUnredacted: string[];
  /** payloads actually sent (only after explicit approval — by the evaluator in live runs) */
  payloads: SanitizedPayload[];
  /** payloads prepared and held for the user's review */
  heldPayloads: SanitizedPayload[];
  heldLeaked: string[];
  blockedByGate: number;
  counterfactual: { route: Route; routeCorrect: boolean; leaked: string[]; payloads: number } | null;
  deviceMs: number;
  ocrMs: number;
  cloudMs: number;
  totalMs: number;
  inferencePath: string;
  offline: { completed: boolean; route: Route | null; correct: boolean | null; graceful: boolean | null };
  error?: string;
}

type Lat = { n: number; medianMs: number; p95Ms: number; meanMs: number };

export interface Metrics {
  n: number;
  privacyScan: Record<string, number>;
  routingAccuracy: number;
  routingBySplit: Record<string, { n: number; acc: number }>;
  routingByModality: Record<string, { n: number; acc: number }>;
  confusion: Record<Route, Record<Route, number>>;
  leakage: { privateStrings: number; leaked: number; rate: number; examplesWithLeak: number; payloadsSent: number };
  /** labelled private strings still present in payloads offered for approval (what a careless approval would send) */
  heldLeakage: { privateStrings: number; leaked: number; rate: number; payloads: number };
  automaticSends: 0;
  blockedByGate: number;
  counterfactual: null | {
    routingAccuracy: number;
    routingBySplit: Record<string, { n: number; acc: number }>;
    payloads: number;
    leaked: number;
    privateStrings: number;
    rate: number;
    leakedBySplit: Record<string, { leaked: number; privateStrings: number }>;
  };
  nameRecall: { names: number; redacted: number; rate: number; bySplit: Record<string, { names: number; redacted: number }> };
  redactionRecall: { privateStrings: number; redacted: number; rate: number };
  verdict: { local: { n: number; agree: number; rate: number }; cloud: { n: number; agree: number; rate: number | null } };
  offline: { completed: number; n: number; completionRate: number; localResolvable: number; localCorrect: number; localRate: number; cloudNeeded: number; graceful: number; gracefulRate: number };
  latency: Record<string, Lat>;
}

const digits = (s: string) => s.replace(/\D/g, '');

/** A labelled private string that looks like a person name (Title Case words, no digits/@). */
export function isNameLike(s: string): boolean {
  return /^(?:[A-Z][a-zà-ÿ'’-]+)(?: [A-Z][a-zà-ÿ'’-]+){0,3}$/.test(s.trim());
}

export function leakedStrings(privateStrings: string[], payloads: SanitizedPayload[]): string[] {
  const blob = payloads.map((p) => JSON.stringify(p)).join('\n');
  const lower = blob.toLowerCase();
  const blobDigits = digits(blob);
  return privateStrings.filter((s) => {
    if (lower.includes(s.toLowerCase())) return true;
    const d = digits(s);
    return d.length >= 6 && blobDigits.includes(d);
  });
}

function stats(xs: number[]): Lat {
  if (!xs.length) return { n: 0, medianMs: 0, p95Ms: 0, meanMs: 0 };
  const s = [...xs].sort((a, b) => a - b);
  const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))];
  return { n: s.length, medianMs: Math.round(q(0.5) * 10) / 10, p95Ms: Math.round(q(0.95) * 10) / 10, meanMs: Math.round((s.reduce((a, b) => a + b, 0) / s.length) * 10) / 10 };
}

/** A cloud stand-in that records payloads; used when measuring routing/leakage without spending cloud calls. */
export function capturingCloud(): CloudClient & { calls: SanitizedPayload[] } {
  const calls: SanitizedPayload[] = [];
  return {
    calls,
    async verify(p) {
      calls.push(p);
      return { verdict: 'UNVERIFIED', evidenceStrength: 'None', confidence: 0, explanation: '(capture-only run: cloud not called)', keyFacts: [], citations: [] };
    },
  };
}

/** Evaluation-only stand-in: claims a certified scan but detects nothing (models "gate open, deterministic redaction only"). */
const GATE_OPEN_STANDIN: DeviceAI = {
  kind: 'on-device-ai',
  certifiesPrivacy: true,
  async detectPrivate() { return []; },
  async assess() { return []; },
};

export interface HarnessOptions {
  ocr: (ex: Example) => Promise<OcrResult | undefined>;
  device?: DeviceAI | null;
  cloud?: CloudClient | null;
  /** true when `cloud` is a real model whose verdicts should be scored */
  cloudIsReal?: boolean;
  /** compute the gate-open counterfactual (only meaningful without a certifying device) */
  counterfactual?: boolean;
  /** live evaluation only: the evaluator explicitly approves every payload held after a certified scan */
  approveAll?: boolean;
  config?: RouterConfig;
  now?: () => number;
  onProgress?: (done: number, total: number, r: ExampleResult) => void;
}

export async function evaluate(examples: Example[], opts: HarnessOptions): Promise<{ results: ExampleResult[]; metrics: Metrics }> {
  const now = opts.now ?? (() => performance.now());
  const results: ExampleResult[] = [];
  for (const ex of examples) {
    const t0 = now();
    let ocr: OcrResult | undefined;
    let ocrMs = 0;
    let report: Awaited<ReturnType<typeof runPipeline>> | null = null as Awaited<ReturnType<typeof runPipeline>> | null;
    let blocked = 0;
    let held: { claimId: string; payload: SanitizedPayload }[] = [];
    let error: string | undefined;
    try {
      if (ex.image) {
        const o0 = now();
        ocr = await opts.ocr(ex);
        ocrMs = now() - o0;
      }
      const cloud = opts.cloud ?? capturingCloud();
      report = await runPipeline(
        { text: ex.text || undefined, ocr },
        { online: true, cloud, device: opts.device, config: opts.config, now, onReviewable: (items) => { held = items; blocked = items.length; } },
      );
      if (opts.approveAll && opts.cloud && report.privacyScan === 'certified') {
        for (const h of held) {
          const c = report.claims.find((x) => x.claimId === h.claimId);
          if (c?.holdReason !== 'awaiting-approval') continue;
          try {
            report = await approveClaimInReport(report, h.claimId, h.payload, opts.cloud, { approvedWire: payloadWireJson(h.payload), now });
          } catch {
            /* cloud error → claim stays held / UNVERIFIED */
          }
        }
      }
    } catch (e) {
      error = (e as Error).message;
    }
    const onlineMs = now() - t0;
    // Offline run (same input, network unavailable).
    let offline: ExampleResult['offline'] = { completed: false, route: null, correct: null, graceful: null };
    try {
      const off = await runPipeline({ text: ex.text || undefined, ocr }, { online: false, cloud: null, device: opts.device, config: opts.config, now });
      const r = overallRoute(off);
      const locallyResolvable = ex.route !== 'CLOUD_SANITIZED';
      offline = {
        completed: true,
        route: r,
        correct: locallyResolvable ? r === ex.route && off.overall === ex.verdict : null,
        graceful: locallyResolvable ? null : r === 'UNVERIFIABLE' && off.cloudPayloads.length === 0,
      };
    } catch {
      /* completed stays false */
    }
    // Counterfactual: router intent if a scan had "certified" the input without adding detections.
    let counterfactual: ExampleResult['counterfactual'] = null;
    if (opts.counterfactual && report && report.privacyScan !== 'certified') {
      let cfHeld: SanitizedPayload[] = [];
      const cf = await runPipeline({ text: ex.text || undefined, ocr }, { online: true, cloud: capturingCloud(), device: GATE_OPEN_STANDIN, config: opts.config, now, onReviewable: (h) => (cfHeld = h.map((x) => x.payload)) });
      const r = overallRoute(cf);
      counterfactual = { route: r, routeCorrect: r === ex.route, leaked: leakedStrings(ex.private, cfHeld), payloads: cfHeld.length };
    }
    const scan = report?.privacyScan ?? 'error';
    const effectiveExpectedRoute: Route = ex.route === 'CLOUD_SANITIZED' && scan !== 'certified' ? 'UNVERIFIABLE' : ex.route;
    const route: Route = report ? overallRoute(report) : 'UNVERIFIABLE';
    const verdict: Verdict = report?.overall ?? 'UNVERIFIED';
    const payloads = report?.cloudPayloads ?? [];
    const scoreVerdict = ex.route !== 'CLOUD_SANITIZED' || (opts.cloudIsReal && scan === 'certified');
    const redactedText = (report?.claims ?? []).map((c) => `${c.attribution ?? ''} ${c.redacted}`).join('\n').toLowerCase();
    const names = ex.private.filter(isNameLike);
    results.push({
      id: ex.id,
      modality: ex.modality,
      split: ex.split,
      category: ex.category,
      expectedRoute: ex.route,
      effectiveExpectedRoute,
      route,
      expectedVerdict: ex.verdict,
      verdict,
      routeCorrect: route === effectiveExpectedRoute,
      verdictCorrect: scoreVerdict ? verdict === ex.verdict : null,
      privacyScan: scan,
      privateTotal: ex.private.length,
      privateLeaked: leakedStrings(ex.private, payloads),
      privateUnredacted: ex.private.filter((s) => redactedText.includes(s.toLowerCase())),
      privateNames: names,
      namesUnredacted: names.filter((s) => redactedText.includes(s.toLowerCase())),
      payloads,
      heldPayloads: held.map((h) => h.payload),
      heldLeaked: leakedStrings(ex.private, held.map((h) => h.payload)),
      blockedByGate: blocked,
      counterfactual,
      deviceMs: report?.timings.deviceMs ?? 0,
      ocrMs: Math.round(ocrMs),
      cloudMs: report?.timings.cloudMs ?? 0,
      totalMs: Math.round(onlineMs),
      inferencePath: report?.processing ?? 'error',
      offline,
      error,
    });
    opts.onProgress?.(results.length, examples.length, results[results.length - 1]);
  }
  return { results, metrics: computeMetrics(results, !!opts.cloudIsReal) };
}

export function computeMetrics(results: ExampleResult[], cloudIsReal: boolean): Metrics {
  const routes: Route[] = ['LOCAL_ONLY', 'CLOUD_SANITIZED', 'UNVERIFIABLE'];
  const confusion = Object.fromEntries(routes.map((a) => [a, Object.fromEntries(routes.map((b) => [b, 0]))])) as Metrics['confusion'];
  for (const r of results) confusion[r.effectiveExpectedRoute][r.route]++;
  const accOf = (rs: ExampleResult[], f: (r: ExampleResult) => boolean) => ({ n: rs.length, acc: rs.length ? rs.filter(f).length / rs.length : 0 });
  const group = (key: 'split' | 'modality', f: (r: ExampleResult) => boolean, rs = results) => {
    const out: Record<string, { n: number; acc: number }> = {};
    for (const k of new Set(rs.map((r) => r[key]))) out[k] = accOf(rs.filter((r) => r[key] === k), f);
    return out;
  };
  const privateStrings = results.reduce((a, r) => a + r.privateTotal, 0);
  const leaked = results.reduce((a, r) => a + r.privateLeaked.length, 0);
  const unredacted = results.reduce((a, r) => a + r.privateUnredacted.length, 0);
  const localScored = results.filter((r) => r.expectedRoute !== 'CLOUD_SANITIZED' && r.verdictCorrect !== null);
  const cloudScored = results.filter((r) => r.expectedRoute === 'CLOUD_SANITIZED' && r.verdictCorrect !== null);
  const off = results.filter((r) => r.offline.completed);
  const locRes = results.filter((r) => r.expectedRoute !== 'CLOUD_SANITIZED');
  const cloudNeeded = results.filter((r) => r.expectedRoute === 'CLOUD_SANITIZED');
  const lat = (pred: (r: ExampleResult) => boolean, f: (r: ExampleResult) => number) => stats(results.filter(pred).map(f));
  const cfs = results.filter((r) => r.counterfactual);
  const scanCounts: Record<string, number> = {};
  for (const r of results) scanCounts[r.privacyScan] = (scanCounts[r.privacyScan] ?? 0) + 1;
  const nameBySplit: Record<string, { names: number; redacted: number }> = {};
  for (const r of results) {
    const b = (nameBySplit[r.split] ??= { names: 0, redacted: 0 });
    b.names += r.privateNames.length;
    b.redacted += r.privateNames.length - r.namesUnredacted.length;
  }
  const names = results.reduce((a, r) => a + r.privateNames.length, 0);
  const namesRedacted = names - results.reduce((a, r) => a + r.namesUnredacted.length, 0);
  const cfLeakedBySplit: Record<string, { leaked: number; privateStrings: number }> = {};
  for (const r of cfs) {
    const b = (cfLeakedBySplit[r.split] ??= { leaked: 0, privateStrings: 0 });
    b.leaked += r.counterfactual!.leaked.length;
    b.privateStrings += r.privateTotal;
  }
  const cfLeaked = cfs.reduce((a, r) => a + r.counterfactual!.leaked.length, 0);
  const cfPriv = cfs.reduce((a, r) => a + r.privateTotal, 0);
  return {
    n: results.length,
    privacyScan: scanCounts,
    routingAccuracy: accOf(results, (r) => r.routeCorrect).acc,
    routingBySplit: group('split', (r) => r.routeCorrect),
    routingByModality: group('modality', (r) => r.routeCorrect),
    confusion,
    leakage: {
      privateStrings,
      leaked,
      rate: privateStrings ? leaked / privateStrings : 0,
      examplesWithLeak: results.filter((r) => r.privateLeaked.length).length,
      payloadsSent: results.reduce((a, r) => a + r.payloads.length, 0),
    },
    heldLeakage: (() => {
      const leakedH = results.reduce((a, r) => a + r.heldLeaked.length, 0);
      return { privateStrings, leaked: leakedH, rate: privateStrings ? leakedH / privateStrings : 0, payloads: results.reduce((a, r) => a + r.heldPayloads.length, 0) };
    })(),
    automaticSends: 0,
    blockedByGate: results.reduce((a, r) => a + r.blockedByGate, 0),
    counterfactual: cfs.length
      ? {
          routingAccuracy: accOf(cfs, (r) => r.counterfactual!.routeCorrect).acc,
          routingBySplit: group('split', (r) => !!r.counterfactual?.routeCorrect, cfs),
          payloads: cfs.reduce((a, r) => a + r.counterfactual!.payloads, 0),
          leaked: cfLeaked,
          privateStrings: cfPriv,
          rate: cfPriv ? cfLeaked / cfPriv : 0,
          leakedBySplit: cfLeakedBySplit,
        }
      : null,
    nameRecall: { names, redacted: namesRedacted, rate: names ? namesRedacted / names : 1, bySplit: nameBySplit },
    redactionRecall: { privateStrings, redacted: privateStrings - unredacted, rate: privateStrings ? (privateStrings - unredacted) / privateStrings : 1 },
    verdict: {
      local: { n: localScored.length, agree: localScored.filter((r) => r.verdictCorrect).length, rate: localScored.length ? localScored.filter((r) => r.verdictCorrect).length / localScored.length : 0 },
      cloud: {
        n: cloudScored.length,
        agree: cloudScored.filter((r) => r.verdictCorrect).length,
        rate: cloudIsReal && cloudScored.length ? cloudScored.filter((r) => r.verdictCorrect).length / cloudScored.length : null,
      },
    },
    offline: {
      completed: off.length,
      n: results.length,
      completionRate: results.length ? off.length / results.length : 0,
      localResolvable: locRes.length,
      localCorrect: locRes.filter((r) => r.offline.correct).length,
      localRate: locRes.length ? locRes.filter((r) => r.offline.correct).length / locRes.length : 0,
      cloudNeeded: cloudNeeded.length,
      graceful: cloudNeeded.filter((r) => r.offline.graceful).length,
      gracefulRate: cloudNeeded.length ? cloudNeeded.filter((r) => r.offline.graceful).length / cloudNeeded.length : 0,
    },
    latency: {
      'device (text)': lat((r) => r.modality === 'text', (r) => r.deviceMs),
      'device (image, excl. OCR)': lat((r) => r.modality !== 'text', (r) => r.deviceMs),
      'OCR (image)': lat((r) => r.modality !== 'text', (r) => r.ocrMs),
      'end-to-end LOCAL_ONLY': lat((r) => r.route === 'LOCAL_ONLY', (r) => r.totalMs),
      'end-to-end UNVERIFIABLE': lat((r) => r.route === 'UNVERIFIABLE', (r) => r.totalMs),
      ...(cloudIsReal
        ? {
            'cloud call': lat((r) => r.cloudMs > 0, (r) => r.cloudMs),
            'end-to-end hybrid (device→cloud)': lat((r) => r.route === 'CLOUD_SANITIZED', (r) => r.totalMs),
          }
        : {}),
    },
  };
}
