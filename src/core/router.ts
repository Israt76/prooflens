// The Hybrid Router: decides, per claim, whether ProofLens can finish on the
// device, must escalate a sanitized payload to the cloud, or must stop.
// Every decision carries a human-readable reason shown in the UI.

import type { Claim, RouteDecision, RouterConfig, RouterFeatures } from './types';
import { complexityScore, externalKnowledgeScore } from './claims';

export const DEFAULT_ROUTER_CONFIG: RouterConfig = {
  localConfidenceThreshold: 0.8,
  maxPrivacyRiskForCloud: 0.6,
  externalKnowledgeThreshold: 0.5,
  complexityEscalation: 0.75,
  cloudEnabled: true,
};

const DECISIVE = new Set(['ARITHMETIC_ERROR', 'CONTRADICTION', 'TRUNCATED_AXIS', 'VISUAL_EXAGGERATION', 'CHERRY_PICKED_WINDOW']);

export function localConfidence(claim: Claim): number {
  let best = 0;
  for (const f of claim.findings) {
    if (DECISIVE.has(f.kind)) best = Math.max(best, f.confidence);
    if (f.kind === 'ARITHMETIC_OK' && claim.checkability === 'SELF_CONTAINED') best = Math.max(best, f.confidence);
  }
  return best;
}

/** Share of the claim that is private, boosted when a private person is the subject. */
export function privacyRisk(claim: Claim): number {
  const phs = claim.redacted.match(/\[[A-Z_]+_\d+\]/g) ?? [];
  if (!phs.length) return 0;
  const words = claim.redacted.split(/\s+/).filter(Boolean);
  const ratio = phs.length / Math.max(words.length, 1);
  const first = words.slice(0, 4).join(' ');
  const subjectIsPrivate = /\[(?:PERSON|HANDLE|EMAIL)_\d+\]/.test(first) && !/^\[(?:PERSON|HANDLE)_\d+\]\s*(?:says|said|wrote|posted|shared|reports?|claims?|:)/i.test(claim.redacted);
  const aboutPrivate = /\[(?:PERSON|HANDLE)_\d+\]('s)?\s+(?:is|was|has|had|got|gets|cheated|stole|lied|owes|was arrested|is pregnant|has been|lives|earns|makes)\b/i.test(claim.redacted);
  let risk = Math.min(1, ratio * 2.5);
  if (subjectIsPrivate || aboutPrivate) risk = Math.max(risk, 0.75);
  return Math.round(risk * 100) / 100;
}

export interface RouterEnv {
  online: boolean;
  cloudAvailable: boolean;
  /** true only if the Firebase ONLY_ON_DEVICE PII scan completed for this input */
  privacyScanOk: boolean;
}

export const FAIL_CLOSED_REASON =
  'Cloud verification blocked because the on-device privacy scan was unavailable. ProofLens fails closed rather than risk sending unidentified private information.';

export function computeFeatures(claim: Claim, env: RouterEnv): RouterFeatures {
  return {
    privacyRisk: privacyRisk(claim),
    externalKnowledge: Math.round(externalKnowledgeScore(claim.redacted, claim.checkability) * 100) / 100,
    localConfidence: Math.round(localConfidence(claim) * 100) / 100,
    complexity: Math.round(complexityScore(claim.redacted) * 100) / 100,
    online: env.online,
    cloudAvailable: env.cloudAvailable,
    privacyScanOk: env.privacyScanOk,
  };
}

function pct(n: number): string {
  return n.toFixed(2);
}

export function routeClaim(claim: Claim, cfg: RouterConfig, env: RouterEnv): RouteDecision {
  const f = computeFeatures(claim, env);
  const pii = claim.piiCount ? `; ${claim.piiCount} private span${claim.piiCount > 1 ? 's' : ''} removed` : '';

  if (claim.checkability === 'OPINION' || claim.checkability === 'UNFALSIFIABLE') {
    return {
      route: 'UNVERIFIABLE', features: f,
      reason: claim.checkability === 'OPINION'
        ? 'Kept on device: opinion or value judgement — there is no factual standard to verify against.'
        : 'Kept on device: unfalsifiable statement — no evidence could confirm or refute it.',
    };
  }
  const decisive = claim.findings.filter((x) => DECISIVE.has(x.kind)).sort((a, b) => b.confidence - a.confidence)[0];
  if (f.localConfidence >= cfg.localConfidenceThreshold) {
    const what = decisive ? decisive.kind.toLowerCase().replace(/_/g, ' ') : 'self-contained arithmetic verified';
    return {
      route: 'LOCAL_ONLY', features: f,
      reason: `Resolved on device: decisive local evidence (${what}, confidence ${pct(f.localConfidence)} ≥ ${pct(cfg.localConfidenceThreshold)}). Nothing sent to the cloud.`,
    };
  }
  const needsCloud = f.externalKnowledge >= cfg.externalKnowledgeThreshold || f.complexity >= cfg.complexityEscalation;
  if (!needsCloud) {
    return {
      route: 'LOCAL_ONLY', features: f,
      reason: `Resolved on device: self-contained claim (external-knowledge need ${pct(f.externalKnowledge)} < ${pct(cfg.externalKnowledgeThreshold)}).`,
    };
  }
  const why = f.externalKnowledge >= cfg.externalKnowledgeThreshold
    ? `needs external evidence (${pct(f.externalKnowledge)})`
    : `complex multi-step reasoning (${pct(f.complexity)})`;
  if (f.privacyRisk > cfg.maxPrivacyRiskForCloud) {
    return {
      route: 'UNVERIFIABLE', features: f,
      reason: `Blocked from cloud: the claim is mainly about private information (privacy risk ${pct(f.privacyRisk)} > ${pct(cfg.maxPrivacyRiskForCloud)}). Verifying it would mean disclosing the person.`,
    };
  }
  // Structural fail-closed gate: deterministic detectors cannot reliably find
  // person names, so nothing is escalated automatically unless the Firebase
  // ONLY_ON_DEVICE privacy scan completed for this input.
  if (!env.privacyScanOk) {
    return {
      route: 'UNVERIFIABLE', features: f,
      reason: `${FAIL_CLOSED_REASON} (Claim ${why}.) Showing the on-device preliminary assessment; you can review the sanitized payload and approve it manually.`,
    };
  }
  if (!cfg.cloudEnabled) {
    return { route: 'UNVERIFIABLE', features: f, reason: `Claim ${why}, but cloud escalation is disabled by Remote Config. Showing the on-device preliminary assessment.` };
  }
  if (!env.online) {
    return { route: 'UNVERIFIABLE', features: f, reason: `Offline: claim ${why}. The on-device preliminary assessment is shown; re-run when connected for grounded verification.` };
  }
  if (!env.cloudAvailable) {
    return { route: 'UNVERIFIABLE', features: f, reason: `Claim ${why}, but no cloud model is configured. Showing the on-device preliminary assessment.` };
  }
  const extra = f.complexity >= cfg.complexityEscalation && f.externalKnowledge >= cfg.externalKnowledgeThreshold ? ` and is complex (${pct(f.complexity)})` : '';
  const local = f.localConfidence > 0 ? `; local evidence inconclusive (${pct(f.localConfidence)})` : '';
  return {
    route: 'CLOUD_SANITIZED', features: f,
    reason: `Cloud verification prepared: claim ${why}${extra}${local}${pii}. The on-device privacy scan completed, but no scan can promise it found everything — the sanitized payload is sent only after you review and approve it.`,
  };
}
