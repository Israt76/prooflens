// Cloud verification on the FREE tier via Firebase AI Logic (Gemini Developer API).
// Google Search grounding is not available on the free tier, so evidence comes
// from ProofLens' own Wikipedia retrieval; Gemini (ONLY_IN_CLOUD, no tools) may
// only judge against those passages, and the answer is validated locally.

import { getGenerativeModel, InferenceMode } from 'firebase/ai';
import { getAILogic } from '../firebase/app';
import type { CloudClient } from '../core/pipeline';
import type { SanitizedPayload } from '../core/types';
import { buildEvidencePrompt, validateVerification, unverified, extractJson, type Passage } from '../core/evidence';
import { assertClean } from '../core/payload';
import { retrieveWikipedia, EvidenceError } from './wikipedia';

export interface CloudDeps {
  retrieve?: (query: string, signal: AbortSignal) => Promise<Passage[]>;
  generate?: (prompt: string, signal: AbortSignal) => Promise<string>;
}

export function makeEvidenceCloudClient(deps: Required<CloudDeps>): CloudClient {
  return {
    async verify(payload: SanitizedPayload) {
      // Final re-check right at the network boundary (query + payload).
      assertClean(JSON.stringify({ q: payload.evidenceQuery, c: payload.claim }).replace(/\[[A-Z_]+_\d+\]/g, ' '), []);
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 45_000);
      try {
        let passages: Passage[] = [];
        try {
          passages = await deps.retrieve(payload.evidenceQuery, ctrl.signal);
        } catch (e) {
          const why = e instanceof EvidenceError && e.reason === 'rate-limited' ? 'is rate-limiting requests right now — try again in a minute' : 'could not be reached';
          return { ...unverified(`The free evidence source (Wikipedia) ${why}, so no verdict is reported. Nothing else was sent.`), trace: { passages: 0, modelCalled: false, modelResponded: false, modelVerdict: null } };
        }
        if (!passages.length) return { ...unverified('No relevant evidence was found on Wikipedia for this claim, so no verdict is reported.'), trace: { passages: 0, modelCalled: false, modelResponded: false, modelVerdict: null } };
        const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const text = await deps.generate(buildEvidencePrompt(payload, passages), ctrl.signal);
        const modelMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
        const raw = extractJson(text) as { verdict?: unknown } | null;
        const modelVerdict = raw && typeof raw.verdict === 'string' ? raw.verdict.slice(0, 20) : null;
        return { ...validateVerification(text, passages, payload.claim), trace: { passages: passages.length, modelCalled: true, modelResponded: true, modelVerdict, modelMs } };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

export function createCloudClient(modelName: string): CloudClient | null {
  const ai = getAILogic();
  if (!ai) return null;
  const model = getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_IN_CLOUD,
    inCloudParams: { model: modelName, generationConfig: { temperature: 0.1, responseMimeType: 'application/json' } },
  });
  return makeEvidenceCloudClient({
    retrieve: (q, signal) => retrieveWikipedia(q, { signal }),
    generate: async (prompt, signal) => (await model.generateContent(prompt, { signal })).response.text(),
  });
}
