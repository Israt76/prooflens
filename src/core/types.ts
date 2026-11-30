// Shared types for the ProofLens pipeline. Everything in src/core is pure
// TypeScript with no DOM or Firebase dependency, so the exact same logic runs
// in the browser, in unit tests and in the offline evaluation harness.

export type PiiType =
  | 'EMAIL'
  | 'PHONE'
  | 'SSN'
  | 'CARD'
  | 'IBAN'
  | 'IP'
  | 'ADDRESS'
  | 'DOB'
  | 'ACCOUNT'
  | 'HANDLE'
  | 'PERSON'
  | 'URL_TOKEN'
  | 'GOV_ID';

export type DetectorSource = 'deterministic' | 'on-device-ai';

export interface PiiSpan {
  type: PiiType;
  start: number;
  end: number;
  text: string;
  source: DetectorSource;
}

export type Checkability = 'FACTUAL' | 'SELF_CONTAINED' | 'OPINION' | 'UNFALSIFIABLE';

export type FindingKind =
  | 'ARITHMETIC_ERROR'
  | 'ARITHMETIC_OK'
  | 'CONTRADICTION'
  | 'TRUNCATED_AXIS'
  | 'VISUAL_EXAGGERATION'
  | 'CHERRY_PICKED_WINDOW'
  | 'MANIPULATION'
  | 'FALSE_CERTAINTY';

export interface Finding {
  kind: FindingKind;
  /** 0..1 — how decisive this finding is on its own */
  confidence: number;
  message: string;
  evidence?: string;
}

export interface ManipulationIndicator {
  category: 'URGENCY' | 'OUTRAGE' | 'FALSE_CERTAINTY' | 'VAGUE_AUTHORITY' | 'CONSPIRACY' | 'ABSOLUTE';
  phrase: string;
}

export interface Claim {
  id: string;
  /** Raw text — NEVER leaves the device. */
  text: string;
  /** Redacted text with placeholders like [PERSON_1]. Safe for cloud. */
  redacted: string;
  /** redacted attribution prefix kept on device, e.g. "Forwarded by [HANDLE_1]" */
  attribution?: string;
  checkability: Checkability;
  findings: Finding[];
  manipulation: ManipulationIndicator[];
  piiCount: number;
}

export type Verdict =
  | 'SUPPORTED'
  | 'FALSE'
  | 'MISLEADING'
  | 'MIXED'
  | 'UNVERIFIED'
  | 'NOT_CHECKABLE';

export type Route = 'LOCAL_ONLY' | 'CLOUD_SANITIZED' | 'UNVERIFIABLE';

export interface RouterFeatures {
  privacyRisk: number; // 0..1
  externalKnowledge: number; // 0..1
  localConfidence: number; // 0..1
  complexity: number; // 0..1
  online: boolean;
  cloudAvailable: boolean;
  /** true only if the Firebase ONLY_ON_DEVICE PII scan completed for this input */
  privacyScanOk: boolean;
}

export interface RouterConfig {
  localConfidenceThreshold: number;
  maxPrivacyRiskForCloud: number;
  externalKnowledgeThreshold: number;
  complexityEscalation: number;
  cloudEnabled: boolean;
}

export interface RouteDecision {
  route: Route;
  features: RouterFeatures;
  reason: string;
}

export interface LocalVerdict {
  verdict: Verdict;
  confidence: number;
  explanation: string;
}

export interface OcrWord {
  text: string;
  bbox: { x0: number; y0: number; x1: number; y1: number };
  /** character offset of this word inside the OCR'd full text */
  start: number;
  end: number;
}

export interface OcrResult {
  text: string;
  words: OcrWord[];
  width: number;
  height: number;
}

export interface Citation {
  title: string;
  uri: string;
}

export type InferencePath = 'Device' | 'Device (deterministic fallback)' | 'Device → Cloud (user-approved)' | 'Device (deterministic) → Cloud (user-approved)';

export interface ClaimReport {
  claimId: string;
  /** redacted text, restored locally for display only */
  redacted: string;
  attribution?: string;
  route: Route;
  routerReason: string;
  features: RouterFeatures;
  verdict: Verdict;
  evidenceStrength: 'Strong' | 'Moderate' | 'Weak' | 'None';
  confidence: number;
  explanation: string;
  manipulation: ManipulationIndicator[];
  findings: Finding[];
  citations: Citation[];
  inferencePath: InferencePath;
  privateFieldsWithheld: number;
  cloudLatencyMs?: number;
  /** Google Search suggestions chip HTML returned with grounded results (displayed as required). */
  searchEntryPoint?: string;
  /** A guard-checked sanitized payload is held on device and can be reviewed and approved. */
  reviewable?: boolean;
  /** Why it is held: the router wants the cloud (certified scan) or the gate failed closed. */
  holdReason?: 'awaiting-approval' | 'fail-closed';
  /** Sent only after explicit user approval of the exact payload. */
  userApproved?: boolean;
  /** Quotes that were verified word-for-word against retrieved sources. */
  quotes?: { sourceId: string; quote: string }[];
}

export interface IntegrityReport {
  id: string;
  createdAt: number;
  modality: 'text' | 'image' | 'image+text';
  overall: Verdict;
  overallLabel: string;
  evidenceStrength: ClaimReport['evidenceStrength'];
  confidence: number;
  claims: ClaimReport[];
  privateInfoWithheld: boolean;
  privateCounts: Partial<Record<PiiType, number>>;
  processing: string;
  deviceModel: 'on-device-ai' | 'deterministic';
  /** certified = Firebase ONLY_ON_DEVICE PII scan completed for this input */
  privacyScan: PrivacyScanStatus;
  timings: { deviceMs: number; cloudMs: number; totalMs: number };
  /** The exact JSON objects that left the device (already sanitized). */
  cloudPayloads: SanitizedPayload[];
}

export type PrivacyScanStatus = 'certified' | 'uncertified-device' | 'failed' | 'unavailable';

declare const sanitizedBrand: unique symbol;

/**
 * A payload that has passed the privacy guard. The brand makes it impossible
 * (at compile time) to hand an un-guarded object to the cloud client.
 */
export interface SanitizedPayload {
  readonly [sanitizedBrand]: true;
  version: 1;
  claimId: string;
  claim: string;
  context: string[];
  localFindings: string[];
  placeholders: string[];
  /** keyword search query sent to the free evidence source (derived from the sanitized claim) */
  evidenceQuery: string;
}
