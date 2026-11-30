// Free, verifiable evidence for cloud verification.
//
// Google Search grounding is not available on the Gemini Developer API free
// tier, so ProofLens retrieves evidence itself (Wikipedia, free and keyless),
// asks Gemini to judge the claim ONLY against those passages, and then
// validates the answer locally:
//   • every quote must appear verbatim in a passage ProofLens actually fetched,
//   • the passage must be relevant to the claim (shared content words),
//   • a definitive verdict needs at least one validated, relevant quote and a
//     real explanation — otherwise the result is UNVERIFIED.
// Citations come from ProofLens' own retrieval, never from model output.

import type { Citation, ClaimReport, SanitizedPayload, Verdict } from './types';
import { payloadWireJson } from './audit';

export interface Passage {
  id: string; // "S1", "S2", …
  title: string;
  url: string;
  text: string;
}

export interface CloudVerification {
  verdict: Verdict;
  evidenceStrength: ClaimReport['evidenceStrength'];
  confidence: number;
  explanation: string;
  keyFacts: string[];
  citations: Citation[];
  /** validated supporting quotes, for display */
  quotes?: { sourceId: string; quote: string }[];
  /** What actually happened on the way to this result (diagnostics only; never stored). */
  trace?: { passages: number; modelCalled: boolean; modelResponded: boolean; modelVerdict: string | null; modelMs?: number };
  /** legacy field (Google Search suggestions); unused on the free tier */
  searchEntryPoint?: string;
}

export { claimKeywords, keywordOverlap, isRelevant, norm } from './keywords';
import { claimKeywords, keywordOverlap, isRelevant, norm } from './keywords';
import { checkAgreement } from './agreement';

/** Deterministic search query derived from the sanitized claim (shown to the user before approval). */
export function buildEvidenceQuery(sanitizedClaim: string): string {
  return claimKeywords(sanitizedClaim).slice(0, 8).join(' ');
}

export const EVIDENCE_INSTRUCTION = `You are ProofLens Cloud Verifier, a careful fact-checker.
You receive ONE claim that was sanitized on the user's device. Tokens like [PERSON_1] are redacted
private values: never guess or reconstruct them.
Judge the claim ONLY against the numbered SOURCE passages provided below. Do not use outside knowledge.
If the passages do not clearly settle the claim, answer UNVERIFIED.
For every supporting point, copy an EXACT sentence or phrase (at least 6 words) from a source passage.`;

export function buildEvidencePrompt(p: SanitizedPayload, passages: Passage[]): string {
  const sources = passages.map((s) => `[${s.id}] ${s.title}\n${s.text}`).join('\n\n');
  return `${EVIDENCE_INSTRUCTION}

SANITIZED PAYLOAD (approved by the user — everything you may know about the claim):
${payloadWireJson(p)}

SOURCES:
${sources || '(none)'}

Respond with ONLY a JSON object, no markdown fences:
{
  "verdict": "SUPPORTED" | "FALSE" | "MISLEADING" | "MIXED" | "UNVERIFIED",
  "confidence": number between 0 and 1,
  "explanation": "2-4 plain-language sentences that refer to the sources by id, e.g. [S1]",
  "quotes": [{ "source": "S1", "quote": "exact text copied from that source" }]
}`;
}

const VERDICTS: Verdict[] = ['SUPPORTED', 'FALSE', 'MISLEADING', 'MIXED', 'UNVERIFIED'];

export function extractJson(text: string): Record<string, unknown> | null {
  const cleaned = text.replace(/```(?:json)?/gi, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

export function unverified(explanation: string): CloudVerification {
  return { verdict: 'UNVERIFIED', evidenceStrength: 'None', confidence: 0.2, explanation, keyFacts: [], citations: [], quotes: [] };
}

/**
 * Validates a model answer against the passages ProofLens retrieved.
 * Anything that cannot be checked is discarded; definitive verdicts without
 * validated, relevant evidence become UNVERIFIED.
 */
export function validateVerification(modelText: string, passages: Passage[], sanitizedClaim: string): CloudVerification {
  const j = extractJson(modelText);
  if (!j) return unverified('The cloud model did not return a readable answer, so no verdict is reported.');
  const keywords = claimKeywords(sanitizedClaim);
  const byId = new Map(passages.map((p) => [p.id.toUpperCase(), p]));
  const raw = Array.isArray(j.quotes) ? (j.quotes as unknown[]) : [];
  const valid: { sourceId: string; quote: string }[] = [];
  for (const q of raw) {
    if (!q || typeof q !== 'object') continue;
    const sourceId = String((q as Record<string, unknown>).source ?? '').replace(/[[\]\s]/g, '').toUpperCase();
    const quote = String((q as Record<string, unknown>).quote ?? '').trim();
    const src = byId.get(sourceId);
    if (!src || quote.split(/\s+/).length < 6) continue;
    if (!norm(src.text).includes(norm(quote))) continue; // must be verbatim from what we fetched
    if (!isRelevant(keywords, src.title + ' ' + src.text)) continue; // source must be about the claim
    if (keywordOverlap(keywords, quote + ' ' + src.title) === 0) continue; // quote must touch the claim
    if (!valid.some((v) => v.sourceId === sourceId && v.quote === quote)) valid.push({ sourceId, quote });
  }
  const sources = [...new Set(valid.map((v) => v.sourceId))];
  const citations: Citation[] = sources.map((id) => byId.get(id)!).map((s) => ({ title: s.title, uri: s.url }));
  const explanation = typeof j.explanation === 'string' ? j.explanation.trim() : '';
  let verdict: Verdict = VERDICTS.includes(j.verdict as Verdict) ? (j.verdict as Verdict) : 'UNVERIFIED';
  const confRaw = Number(j.confidence);
  let confidence = Number.isFinite(confRaw) ? Math.max(0, Math.min(1, confRaw)) : 0.5;
  const strength: ClaimReport['evidenceStrength'] = sources.length >= 2 ? 'Strong' : sources.length === 1 ? 'Moderate' : 'None';
  const reasons: string[] = [];
  if (!valid.length) reasons.push(passages.length ? 'no quote could be matched word-for-word to a relevant retrieved source' : 'no evidence passages were found');
  if (explanation.length < 30) reasons.push('the explanation was missing or too short');
  if (verdict !== 'UNVERIFIED' && reasons.length) {
    const leaned = verdict;
    verdict = 'UNVERIFIED';
    confidence = Math.min(confidence, 0.3);
    return {
      verdict, evidenceStrength: citations.length ? strength : 'None', confidence,
      explanation: `Not enough verified evidence for a verdict (${reasons.join('; ')}). The model leaned ${leaned}, which ProofLens does not report as a verdict.${explanation ? ` Model notes: ${explanation}` : ''}`,
      keyFacts: [], citations, quotes: valid,
    };
  }
  // The verdict must also agree LOGICALLY with what the verified quotes say.
  if (verdict !== 'UNVERIFIED') {
    const ag = checkAgreement(sanitizedClaim, valid.map((v) => v.quote), verdict as 'SUPPORTED' | 'FALSE' | 'MISLEADING' | 'MIXED', [...new Set(valid.map((v) => byId.get(v.sourceId)!.title))]);
    if (!ag.agrees) {
      return {
        verdict: 'UNVERIFIED', evidenceStrength: 'Weak', confidence: Math.min(confidence, 0.3),
        explanation: `The model answered ${verdict}, but that does not agree with the verified quotes (${ag.reason}), so agreement could not be established and no verdict is reported.${explanation ? ` Model notes: ${explanation}` : ''}`,
        keyFacts: [], citations, quotes: valid,
      };
    }
  }
  confidence = Math.min(confidence, sources.length >= 2 ? 0.9 : sources.length === 1 ? 0.7 : 0.3);
  return {
    verdict,
    evidenceStrength: verdict === 'UNVERIFIED' ? (citations.length ? 'Weak' : 'None') : strength,
    confidence,
    explanation: explanation || 'No explanation returned.',
    keyFacts: valid.map((v) => v.quote).slice(0, 4),
    citations,
    quotes: valid,
  };
}
