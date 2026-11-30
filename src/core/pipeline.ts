// End-to-end ProofLens pipeline. Dependency-injected so the same code runs
// in the browser (with Chrome's on-device model + Firebase cloud), in tests
// (with fakes) and in the offline evaluation harness (deterministic only).

import type {
  Claim, ClaimReport, Finding, IntegrityReport, InferencePath, LocalVerdict, OcrResult, PiiSpan, PiiType, PrivacyScanStatus,
  RouteDecision, RouterConfig, SanitizedPayload, Verdict, Checkability, ManipulationIndicator,
} from './types';
import { detectDeterministic, spansFromStrings, escapeRe } from './pii';
import { redact, restore, type Redaction, placeholderForSpan } from './redact';
import { splitSentences, isClaimCandidate, classifyCheckability, splitAttribution } from './claims';
import { analyzeArithmetic } from './analyzers/arithmetic';
import { analyzeContradictions } from './analyzers/contradictions';
import { analyzeManipulation } from './analyzers/manipulation';
import { analyzeChart, chartGeometry, type ChartGeometry } from './analyzers/chart';
import { routeClaim, DEFAULT_ROUTER_CONFIG, FAIL_CLOSED_REASON } from './router';
import { buildSanitizedPayload, PrivacyViolation } from './payload';
import type { CloudVerification } from './cloudProtocol';
import { fingerprint, payloadWireJson, newInputId, type PrivacyAuditEvent } from './audit';

/** On-device model (Chrome built-in AI via Firebase AI Logic, ONLY_ON_DEVICE). */
export interface DeviceAI {
  readonly kind: 'on-device-ai';
  /**
   * true only for the Firebase AI Logic ONLY_ON_DEVICE implementation whose
   * responses were verified as InferenceSource.ON_DEVICE. Only a completed,
   * certifying scan unlocks automatic cloud escalation.
   */
  readonly certifiesPrivacy: boolean;
  detectPrivate(rawText: string): Promise<{ text: string; type: PiiType }[]>;
  assess(redactedSentences: string[]): Promise<{ index: number; checkability?: Checkability; manipulation?: string[] }[]>;
}

export interface CloudClient {
  verify(payload: SanitizedPayload): Promise<CloudVerification>;
}

export interface PipelineInput {
  text?: string;
  ocr?: OcrResult;
}

export interface PipelineEnv {
  online: boolean;
  config?: RouterConfig;
  device?: DeviceAI | null;
  cloud?: CloudClient | null;
  /** Called with every payload just before it is sent (for the UI and leakage audits). */
  onPayload?: (p: SanitizedPayload) => void;
  /**
   * Receives payloads that were built and guard-checked but NOT sent because the
   * fail-closed gate blocked automatic escalation. They are sent only if the
   * user explicitly approves them (see approveAndVerify).
   */
  onReviewable?: (items: { claimId: string; payload: SanitizedPayload }[]) => void;
  onStage?: (e: StageEvent) => void;
  /** Receives the device-only analysis (raw text, redaction map). Never serialised. */
  onLocal?: (local: LocalAnalysis) => void;
  /** Privacy audit trail (statuses, routes, fingerprints, sanitized payloads only). */
  audit?: (e: PrivacyAuditEvent) => void;
  now?: () => number;
}

export type StageEvent =
  | { stage: 'device'; step: string; detail?: string }
  | { stage: 'router'; decisions: RouteDecision[]; claims: Claim[] }
  | { stage: 'cloud'; step: string; claimId?: string; detail?: string }
  | { stage: 'done' };

export interface LocalAnalysis {
  rawText: string;
  redaction: Redaction;
  claims: Claim[];
  sentences: string[];
  chart: ChartGeometry | null;
  deviceMode: 'on-device-ai' | 'deterministic';
  privacyScan: PrivacyScanStatus;
  deviceErrors: string[];
  deviceMs: number;
  /** offset of the OCR text inside rawText (for mapping spans onto image words) */
  ocrOffset: number;
  inputId: string;
}

const MAX_CLAIMS = 6;
/** Characters per on-device scan call; small enough for Chrome's on-device context window. */
export const SCAN_CHUNK_CHARS = 2400;
export const SCAN_CHUNK_OVERLAP = 200;
export const MAX_SCAN_CHUNKS = 60;

/** Overlapping [start, end) ranges covering the whole text, cut at whitespace where possible. */
export function chunkRanges(text: string, size = SCAN_CHUNK_CHARS, overlap = SCAN_CHUNK_OVERLAP): [number, number][] {
  const out: [number, number][] = [];
  if (!text.length) return out;
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + size);
    if (end < text.length) {
      const ws = text.lastIndexOf(' ', end);
      const nl = text.lastIndexOf('\n', end);
      const cut = Math.max(ws, nl);
      if (cut > start + size / 2) end = cut;
    }
    out.push([start, end]);
    if (end >= text.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return out;
}

export function rangesCover(ranges: [number, number][], length: number): boolean {
  let covered = 0;
  for (const [a, b] of ranges) {
    if (a > covered) return false;
    covered = Math.max(covered, b);
  }
  return covered >= length;
}

export async function analyzeLocally(input: PipelineInput, env: Pick<PipelineEnv, 'device' | 'onStage' | 'now' | 'audit'> & { inputId?: string }): Promise<LocalAnalysis> {
  const now = env.now ?? (() => performance.now());
  const t0 = now();
  const ocrText = input.ocr?.text?.trim() ?? '';
  const rawText = [input.text?.trim() ?? '', ocrText].filter(Boolean).join('\n\n');
  const deviceErrors: string[] = [];
  const inputId = env.inputId ?? newInputId();
  env.audit?.({ type: 'input', inputId, at: Date.now(), rawChars: rawText.length });

  env.onStage?.({ stage: 'device', step: 'pii', detail: 'Deterministic detectors (regex + validators)' });
  let spans: PiiSpan[] = detectDeterministic(rawText);
  let deviceMode: LocalAnalysis['deviceMode'] = 'deterministic';
  let privacyScan: PrivacyScanStatus = 'unavailable';
  let scanChunks = 0;
  if (env.device && rawText.length) {
    const mode = env.device.certifiesPrivacy ? 'Firebase AI Logic ONLY_ON_DEVICE' : 'Prompt API (uncertified)';
    const ranges = chunkRanges(rawText);
    try {
      if (!ranges.length || ranges.length > MAX_SCAN_CHUNKS) throw new Error(`input too large to scan on device (${ranges.length} chunks)`);
      if (!rangesCover(ranges, rawText.length)) throw new Error('chunking did not cover the whole input');
      const proposed: { text: string; type: PiiType }[] = [];
      for (let c = 0; c < ranges.length; c++) {
        env.onStage?.({ stage: 'device', step: 'pii-ai', detail: `On-device privacy scan ${c + 1}/${ranges.length}` });
        const [a, b] = ranges[c];
        proposed.push(...(await env.device.detectPrivate(rawText.slice(a, b))));
        scanChunks++;
      }
      spans = [...spans, ...spansFromStrings(rawText, proposed)];
      deviceMode = 'on-device-ai';
      privacyScan = env.device.certifiesPrivacy ? 'certified' : 'uncertified-device';
      env.audit?.({ type: 'privacy-scan', inputId, at: Date.now(), status: privacyScan, mode, detections: proposed.length, chunks: scanChunks, scannedChars: rawText.length, totalChars: rawText.length });
    } catch (e) {
      // Any chunk that was not scanned means the input is NOT certified.
      privacyScan = 'failed';
      deviceErrors.push(`on-device privacy scan did not complete (${(e as Error).name || 'Error'})`);
      env.audit?.({ type: 'privacy-scan', inputId, at: Date.now(), status: 'failed', mode, detections: 0, chunks: scanChunks, scannedChars: 0, totalChars: rawText.length, error: (e as Error).name || 'Error' });
    }
  } else if (env.device) {
    privacyScan = env.device.certifiesPrivacy ? 'certified' : 'uncertified-device';
    env.audit?.({ type: 'privacy-scan', inputId, at: Date.now(), status: privacyScan, mode: env.device.certifiesPrivacy ? 'Firebase AI Logic ONLY_ON_DEVICE' : 'Prompt API (uncertified)', detections: 0, chunks: 0, scannedChars: 0, totalChars: 0 });
  } else {
    env.audit?.({ type: 'privacy-scan', inputId, at: Date.now(), status: 'unavailable', mode: 'none', detections: 0, chunks: 0, scannedChars: 0, totalChars: rawText.length });
  }
  const redaction = redact(rawText, spans);

  env.onStage?.({ stage: 'device', step: 'claims', detail: 'Extracting claims from the redacted text' });
  const sentences = splitSentences(redaction.redacted);
  const geo = input.ocr ? chartGeometry(input.ocr) : null;
  const contradictions = analyzeContradictions(sentences);

  env.onStage?.({ stage: 'device', step: 'analyze', detail: 'Arithmetic, contradictions, chart and language checks' });
  let candidates = sentences.map((s, i) => ({ s, i })).filter(({ s }) => isClaimCandidate(s));
  // For charts, the caption/title is the claim: use the clean title (without
  // axis numbers that OCR may have merged into the same line).
  if (geo?.isChart && geo.title) {
    const known = [...redaction.map.values()].map((text) => ({ text, type: 'PERSON' as PiiType }));
    const titleRedacted = redactWithMap(geo.title, [...detectDeterministic(geo.title), ...spansFromStrings(geo.title, known)], redaction);
    const key = titleRedacted.slice(0, 15);
    const hit = candidates.find(({ s }) => s.includes(key));
    if (hit) {
      sentences[hit.i] = titleRedacted;
      hit.s = titleRedacted;
    } else {
      sentences.push(titleRedacted);
      candidates = [{ s: titleRedacted, i: sentences.length - 1 }, ...candidates];
    }
    // Axis/legend labels ("Brand A Brand B") are not claims; keep the title and real sentences.
    candidates = candidates.filter(({ s }) => s === titleRedacted || (s.split(/\s+/).length >= 6 && /[.!?]$/.test(s)));
  }
  // Prefer sentences with findings or numbers when there are too many.
  const scored = candidates.map((c) => {
    const ar = analyzeArithmetic(c.s);
    const man = analyzeManipulation(c.s);
    const findings: Finding[] = [...ar, ...(contradictions.get(c.i) ?? []), ...man.findings];
    return { ...c, findings, man, score: findings.length * 2 + (/\d/.test(c.s) ? 1 : 0) };
  });
  const chosen = scored.length > MAX_CLAIMS ? [...scored].sort((a, b) => b.score - a.score).slice(0, MAX_CLAIMS).sort((a, b) => a.i - b.i) : scored;

  // Manipulation in non-claim sentences (e.g. "Share before it's deleted!!")
  // is attached to the nearest preceding claim (or the first one).
  if (chosen.length) {
    for (let i = 0; i < sentences.length; i++) {
      if (chosen.some((c) => c.i === i)) continue;
      const man = analyzeManipulation(sentences[i]);
      if (!man.indicators.length) continue;
      const target = [...chosen].reverse().find((c) => c.i < i) ?? chosen[0];
      for (const ind of man.indicators) if (!target.man.indicators.some((x) => x.category === ind.category)) target.man.indicators.push(ind);
      const existing = target.findings.find((f) => f.kind === 'MANIPULATION');
      const n = target.man.indicators.filter((x) => x.category !== 'ABSOLUTE').length;
      const msg = `${n} manipulation indicator${n > 1 ? 's' : ''}: ${target.man.indicators.map((k) => k.category.toLowerCase().replace('_', ' ')).join(', ')}.`;
      if (existing) existing.message = msg;
      else target.findings.push({ kind: 'MANIPULATION', confidence: Math.min(0.3 + 0.12 * n, 0.7), message: msg });
    }
  }

  // Chart findings attach to the claim that best describes the chart.
  if (geo?.isChart && chosen.length) {
    const target = chosen.find((c) => geo.title && c.s.includes(geo.title.slice(0, 15))) ?? chosen[0];
    target.findings.push(...analyzeChart(geo, target.s));
  }

  let aiVotes: Awaited<ReturnType<DeviceAI['assess']>> = [];
  if (env.device && chosen.length) {
    try {
      env.onStage?.({ stage: 'device', step: 'assess-ai', detail: 'On-device model classifying checkability & framing' });
      aiVotes = await env.device.assess(chosen.map((c) => c.s));
    } catch (e) {
      deviceErrors.push(`on-device assessment unavailable (${(e as Error).name || "Error"})`);
    }
  }

  const claims: Claim[] = chosen.map((c, k) => {
    const hasArith = c.findings.some((f) => f.kind === 'ARITHMETIC_OK' || f.kind === 'ARITHMETIC_ERROR');
    let checkability = classifyCheckability(c.s, hasArith);
    const vote = aiVotes.find((v) => v.index === k);
    if (vote?.checkability && (vote.checkability === 'OPINION' || vote.checkability === 'UNFALSIFIABLE') && checkability === 'FACTUAL' && !/\d/.test(c.s)) {
      checkability = vote.checkability;
    }
    const manipulation: ManipulationIndicator[] = [...c.man.indicators];
    for (const m of vote?.manipulation ?? []) {
      const cat = m.toUpperCase() as ManipulationIndicator['category'];
      if (['URGENCY', 'OUTRAGE', 'FALSE_CERTAINTY', 'VAGUE_AUTHORITY', 'CONSPIRACY'].includes(cat) && !manipulation.some((x) => x.category === cat)) {
        manipulation.push({ category: cat, phrase: '(on-device model)' });
      }
    }
    const { attribution, core } = splitAttribution(c.s);
    return {
      id: `c${k + 1}`,
      text: restore(core, redaction.map),
      redacted: core,
      ...(attribution ? { attribution } : {}),
      checkability,
      findings: c.findings,
      manipulation,
      piiCount: (c.s.match(/\[[A-Z_]+_\d+\]/g) ?? []).length,
    };
  });

  return { rawText, redaction, claims, sentences, chart: geo, deviceMode, privacyScan, deviceErrors, deviceMs: now() - t0, ocrOffset: ocrText ? rawText.length - ocrText.length : -1, inputId };
}

/** Redacts `text` with placeholders consistent with an existing redaction map. */
function redactWithMap(text: string, spans: PiiSpan[], base: Redaction): string {
  const r = redact(text, spans);
  return r.redacted.replace(/\[([A-Z_]+_\d+)\]/g, (ph) => {
    const orig = r.map.get(ph);
    if (!orig) return ph;
    const known = placeholderForSpan(base, orig, { start: 0, end: orig.length });
    return known !== '[REDACTED]' ? known : ph;
  });
}

export function localVerdict(claim: Claim): LocalVerdict {
  const byKind = (k: Finding['kind']) => claim.findings.filter((f) => f.kind === k).sort((a, b) => b.confidence - a.confidence)[0];
  const err = byKind('ARITHMETIC_ERROR') ?? byKind('CONTRADICTION');
  if (err && err.confidence >= 0.8) return { verdict: 'FALSE', confidence: err.confidence, explanation: err.message };
  const mis = claim.findings
    .filter((f) => f.kind === 'VISUAL_EXAGGERATION' || f.kind === 'TRUNCATED_AXIS' || f.kind === 'CHERRY_PICKED_WINDOW')
    .sort((a, b) => b.confidence - a.confidence)[0];
  if (mis && mis.confidence >= 0.8) return { verdict: 'MISLEADING', confidence: mis.confidence, explanation: mis.message };
  if (claim.checkability === 'OPINION') return { verdict: 'NOT_CHECKABLE', confidence: 0.85, explanation: 'This is an opinion or value judgement, so it cannot be true or false.' };
  if (claim.checkability === 'UNFALSIFIABLE') return { verdict: 'NOT_CHECKABLE', confidence: 0.8, explanation: 'No possible evidence could confirm or refute this statement.' };
  const ok = byKind('ARITHMETIC_OK');
  if (ok && claim.checkability === 'SELF_CONTAINED') return { verdict: 'SUPPORTED', confidence: ok.confidence, explanation: ok.message };
  const weak = claim.findings.filter((f) => f.kind !== 'ARITHMETIC_OK').map((f) => f.message);
  return {
    verdict: 'UNVERIFIED',
    confidence: 0.3,
    explanation: weak.length
      ? `Preliminary (device only): ${weak.join(' ')} External evidence is needed for a verdict.`
      : 'Preliminary (device only): no internal problems found. External evidence is needed for a verdict.',
  };
}

function strengthFromLocal(v: LocalVerdict): ClaimReport['evidenceStrength'] {
  if (v.verdict === 'FALSE' || v.verdict === 'MISLEADING' || v.verdict === 'SUPPORTED') return v.confidence >= 0.9 ? 'Strong' : 'Moderate';
  return 'None';
}

const SEVERITY: Record<Verdict, number> = { FALSE: 5, MISLEADING: 4, MIXED: 3, UNVERIFIED: 2, SUPPORTED: 1, NOT_CHECKABLE: 0 };

export function overallVerdict(claims: ClaimReport[]): { overall: Verdict; label: string } {
  const checkable = claims.filter((c) => c.verdict !== 'NOT_CHECKABLE');
  if (!checkable.length) return { overall: 'NOT_CHECKABLE', label: 'NOT CHECKABLE' };
  const verdicts = new Set(checkable.map((c) => c.verdict));
  const hasBad = verdicts.has('FALSE') || verdicts.has('MISLEADING');
  const hasGood = verdicts.has('SUPPORTED');
  if (hasBad && hasGood) return { overall: 'MIXED', label: 'MIXED' };
  const worst = [...checkable].sort((a, b) => SEVERITY[b.verdict] - SEVERITY[a.verdict])[0].verdict;
  return { overall: worst, label: worst.replace('_', ' ') };
}

export async function runPipeline(input: PipelineInput, env: PipelineEnv): Promise<IntegrityReport> {
  const now = env.now ?? (() => performance.now());
  const t0 = now();
  const cfg = env.config ?? DEFAULT_ROUTER_CONFIG;
  const local = await analyzeLocally(input, { ...env, inputId: newInputId() });
  env.onLocal?.(local);
  const inputId = local.inputId;
  const privacyScanOk = local.privacyScan === 'certified';
  const decisions = local.claims.map((c) => routeClaim(c, cfg, { online: env.online, cloudAvailable: !!env.cloud, privacyScanOk }));
  decisions.forEach((d, i) => env.audit?.({ type: 'route', inputId, at: Date.now(), claimId: local.claims[i].id, route: d.route, gate: privacyScanOk ? 'open' : 'closed' }));
  env.onStage?.({ stage: 'router', decisions, claims: local.claims });

  const secrets = [...local.redaction.map.values()];
  const reviewable: { claimId: string; payload: SanitizedPayload }[] = [];
  const reports: ClaimReport[] = [];
  const devicePath: InferencePath = local.deviceMode === 'on-device-ai' ? 'Device' : 'Device (deterministic fallback)';

  for (let i = 0; i < local.claims.length; i++) {
    const claim = local.claims[i];
    const d = decisions[i];
    const lv = localVerdict(claim);
    const base: ClaimReport = {
      claimId: claim.id,
      redacted: claim.redacted,
      ...(claim.attribution ? { attribution: claim.attribution } : {}),
      route: d.route,
      routerReason: d.reason,
      features: d.features,
      verdict: lv.verdict,
      evidenceStrength: strengthFromLocal(lv),
      confidence: lv.confidence,
      explanation: lv.explanation,
      manipulation: claim.manipulation,
      findings: claim.findings,
      citations: [],
      inferencePath: devicePath,
      privateFieldsWithheld: claim.piiCount,
    };
    const failClosed = d.route === 'UNVERIFIABLE' && !privacyScanOk && d.reason.startsWith(FAIL_CLOSED_REASON);
    const wantsCloud = d.route === 'CLOUD_SANITIZED';
    if (!failClosed && !wantsCloud) {
      reports.push(base);
      continue;
    }
    // NOTHING is sent automatically. A guard-checked payload is prepared and held
    // on the device until the user reviews and approves the exact bytes.
    const holdReason = wantsCloud ? 'awaiting-approval' : 'fail-closed';
    try {
      const held = buildClaimPayload(local, claim, secrets);
      reviewable.push({ claimId: claim.id, payload: held });
      env.audit?.({ type: 'payload-held', inputId, at: Date.now(), claimId: claim.id, fingerprint: fingerprint(payloadWireJson(held)), reason: holdReason });
      reports.push({ ...base, reviewable: true, holdReason });
    } catch (e) {
      if (!(e instanceof PrivacyViolation)) throw e;
      env.audit?.({ type: 'guard-blocked', inputId, at: Date.now(), claimId: claim.id, message: e.message });
      reports.push({ ...base, route: 'UNVERIFIABLE', routerReason: `${d.reason} The privacy guard refused to build a payload (fail-closed): ${e.message}` });
    }
  }
  if (reviewable.length) env.onReviewable?.(reviewable);
  env.onStage?.({ stage: 'done' });

  return finalizeReport({
    id: `r_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    createdAt: Date.now(),
    modality: input.ocr && input.text ? 'image+text' : input.ocr ? 'image' : 'text',
    overall: 'UNVERIFIED',
    overallLabel: '',
    evidenceStrength: 'None',
    confidence: 0,
    claims: reports,
    privateInfoWithheld: local.redaction.map.size > 0,
    privateCounts: local.redaction.counts,
    processing: 'Device',
    deviceModel: local.deviceMode,
    privacyScan: local.privacyScan,
    timings: { deviceMs: Math.round(local.deviceMs), cloudMs: 0, totalMs: Math.round(now() - t0) },
    cloudPayloads: [],
  });
}

/** Recomputes every report-level field from the claim reports (used after any change). */
export function finalizeReport(r: IntegrityReport): IntegrityReport {
  const { overall, label } = overallVerdict(r.claims);
  const scored = r.claims.filter((c) => c.verdict !== 'NOT_CHECKABLE');
  const strengths = ['Strong', 'Moderate', 'Weak', 'None'] as const;
  const best = scored.length ? strengths[Math.min(...scored.map((c) => strengths.indexOf(c.evidenceStrength)))] : 'None';
  const conf = r.claims.length ? r.claims.reduce((a, c) => a + c.confidence, 0) / r.claims.length : 0;
  const cloudMs = r.claims.reduce((a, c) => a + (c.cloudLatencyMs ?? 0), 0);
  return {
    ...r,
    overall,
    overallLabel: label,
    evidenceStrength: best,
    confidence: Math.round(conf * 100) / 100,
    processing: r.claims.some((c) => c.inferencePath.includes('Cloud')) ? 'Device → Cloud' : 'Device',
    timings: { deviceMs: r.timings.deviceMs, cloudMs, totalMs: Math.max(r.timings.totalMs, r.timings.deviceMs + cloudMs) },
  };
}

function buildClaimPayload(local: LocalAnalysis, claim: Claim, secrets: string[]): SanitizedPayload {
  const pos = local.claims.indexOf(claim);
  const ctx = [local.claims[pos - 1]?.redacted, local.claims[pos + 1]?.redacted].filter((s): s is string => !!s);
  return buildSanitizedPayload(claim, ctx, secrets);
}

/**
 * Sends ONE held payload after the user has inspected it and explicitly
 * approved it. `approvedWire` must be the exact text the user saw.
 */
export async function approveAndVerify(
  claim: ClaimReport,
  payload: SanitizedPayload,
  cloud: CloudClient,
  opts: { approvedWire: string; onPayload?: (p: SanitizedPayload) => void; now?: () => number; audit?: (e: PrivacyAuditEvent) => void; inputId?: string; scanStatus?: PrivacyScanStatus },
): Promise<ClaimReport> {
  if (!claim.reviewable || payload.claimId !== claim.claimId) throw new Error('This claim has no payload awaiting review.');
  const wire = payloadWireJson(payload);
  if (opts?.approvedWire !== wire) throw new Error('Approved payload does not match the payload to be sent.');
  const now = opts.now ?? (() => performance.now());
  opts.onPayload?.(payload);
  opts.audit?.({ type: 'payload-sent', inputId: opts.inputId ?? 'unknown', at: Date.now(), claimId: claim.claimId, trigger: 'user-approved', scanStatus: opts.scanStatus ?? 'unavailable', fingerprint: fingerprint(wire), bytes: new TextEncoder().encode(wire).length });
  const t0 = now();
  const res = await cloud.verify(payload);
  const ms = now() - t0;
  const certified = opts.scanStatus === 'certified';
  return {
    ...claim,
    route: 'CLOUD_SANITIZED',
    reviewable: false,
    userApproved: true,
    routerReason: `${claim.routerReason} → You reviewed and approved this exact sanitized payload, so it was sent.`,
    verdict: res.verdict,
    evidenceStrength: res.evidenceStrength,
    confidence: res.confidence,
    explanation: res.explanation,
    citations: res.citations,
    inferencePath: certified ? 'Device → Cloud (user-approved)' : 'Device (deterministic) → Cloud (user-approved)',
    cloudLatencyMs: Math.round(ms),
    ...(res.quotes?.length ? { quotes: res.quotes } : {}),
    ...(res.searchEntryPoint ? { searchEntryPoint: res.searchEntryPoint } : {}),
  };
}

/** Approves one held claim inside a report and returns the fully recalculated report. */
export async function approveClaimInReport(
  report: IntegrityReport,
  claimId: string,
  payload: SanitizedPayload,
  cloud: CloudClient,
  opts: Parameters<typeof approveAndVerify>[3],
): Promise<IntegrityReport> {
  const idx = report.claims.findIndex((c) => c.claimId === claimId);
  if (idx < 0) throw new Error('Unknown claim.');
  const updated = await approveAndVerify(report.claims[idx], payload, cloud, { scanStatus: report.privacyScan, ...opts });
  const claims = report.claims.map((c, i) => (i === idx ? updated : c));
  return finalizeReport({ ...report, claims, cloudPayloads: [...report.cloudPayloads, payload], timings: { ...report.timings, totalMs: report.timings.totalMs + (updated.cloudLatencyMs ?? 0) } });
}

/** Carries the user's manual redactions (placeholder → term) into every text field of a report. */
export function applyManualToReport(report: IntegrityReport, manual: Map<string, string>): IntegrityReport {
  if (!manual.size) return report;
  const terms = [...manual].sort((a, b) => b[1].length - a[1].length);
  const sub = (s: string) => terms.reduce((acc, [ph, t]) => acc.replace(new RegExp(escapeRe(t), 'gi'), ph), s);
  return {
    ...report,
    claims: report.claims.map((c) => ({
      ...c,
      redacted: sub(c.redacted),
      ...(c.attribution ? { attribution: sub(c.attribution) } : {}),
      routerReason: sub(c.routerReason),
      explanation: sub(c.explanation),
      findings: c.findings.map((f) => ({ ...f, message: sub(f.message), ...(f.evidence ? { evidence: sub(f.evidence) } : {}) })),
      manipulation: c.manipulation.map((m) => ({ ...m, phrase: sub(m.phrase) })),
    })),
  };
}

export function overallRoute(report: IntegrityReport): 'LOCAL_ONLY' | 'CLOUD_SANITIZED' | 'UNVERIFIABLE' {
  if (report.claims.some((c) => c.route === 'CLOUD_SANITIZED')) return 'CLOUD_SANITIZED';
  if (report.claims.some((c) => c.route === 'LOCAL_ONLY')) return 'LOCAL_ONLY';
  return 'UNVERIFIABLE';
}
