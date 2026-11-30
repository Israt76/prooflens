// Cloud verification protocol (free tier): retrieved passages + Gemini without
// tools + local validation. See evidence.ts for the details.
import type { SanitizedPayload } from './types';
import { buildEvidencePrompt } from './evidence';

export { buildEvidencePrompt, validateVerification, extractJson, unverified, buildEvidenceQuery, type CloudVerification, type Passage } from './evidence';

/** Prompt with no passages (used by audits to check payload/prompt parity). */
export function buildCloudPrompt(p: SanitizedPayload): string {
  return buildEvidencePrompt(p, []);
}
