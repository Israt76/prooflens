// On-device AI via Firebase AI Logic hybrid inference in ONLY_ON_DEVICE mode.
// ONLY_ON_DEVICE means the SDK throws instead of falling back to the cloud,
// which is what lets ProofLens hand the model RAW input safely.

import { getGenerativeModel, InferenceMode, InferenceSource, type GenerativeModel } from 'firebase/ai';
import { getAILogic } from '../firebase/app';
import { SCAN_CHUNK_CHARS, type DeviceAI } from '../core/pipeline';
import type { Checkability, PiiType } from '../core/types';

export type DeviceStatus = 'available' | 'downloadable' | 'downloading' | 'unavailable' | 'unsupported';

interface LanguageModelStatic {
  availability(opts?: unknown): Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>;
}

const EXPECTED = { expectedInputs: [{ type: 'text' as const, languages: ['en'] }], expectedOutputs: [{ type: 'text' as const, languages: ['en'] }] };

function lm(): LanguageModelStatic | null {
  return (globalThis as unknown as { LanguageModel?: LanguageModelStatic }).LanguageModel ?? null;
}

export async function deviceStatus(): Promise<DeviceStatus> {
  const L = lm();
  if (!L) return 'unsupported';
  try {
    return await L.availability(EXPECTED);
  } catch {
    return 'unavailable';
  }
}

const PII_TYPES: PiiType[] = ['PERSON', 'EMAIL', 'PHONE', 'ADDRESS', 'ACCOUNT', 'GOV_ID', 'DOB', 'HANDLE', 'CARD', 'SSN', 'IP'];

const PII_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: { text: { type: 'string' }, type: { type: 'string', enum: PII_TYPES } },
        required: ['text', 'type'],
      },
    },
  },
  required: ['items'],
};

const ASSESS_SCHEMA = {
  type: 'object',
  properties: {
    sentences: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          index: { type: 'integer' },
          checkability: { type: 'string', enum: ['FACTUAL', 'OPINION', 'UNFALSIFIABLE'] },
          manipulation: { type: 'array', items: { type: 'string', enum: ['URGENCY', 'OUTRAGE', 'FALSE_CERTAINTY', 'VAGUE_AUTHORITY', 'CONSPIRACY'] } },
        },
        required: ['index', 'checkability', 'manipulation'],
      },
    },
  },
  required: ['sentences'],
};

const PII_PROMPT = `You are a privacy filter running locally on the user's device.
List every piece of personal or sensitive information in the TEXT below:
names of private individuals (NOT public figures, companies, agencies, or places), email addresses,
phone numbers, street addresses, account/ID/policy/order numbers, dates of birth, usernames/handles,
card numbers. Copy each item EXACTLY as it appears. If there is none, return an empty list.

TEXT:
`;

const ASSESS_PROMPT = `You classify sentences for a fact-checking tool. For each numbered sentence decide:
- checkability: FACTUAL (could be checked against evidence), OPINION (value judgement/taste), or UNFALSIFIABLE (no evidence could settle it)
- manipulation: any of URGENCY, OUTRAGE, FALSE_CERTAINTY, VAGUE_AUTHORITY, CONSPIRACY that the wording uses (empty if none).
Placeholders like [PERSON_1] are redacted values.

SENTENCES:
`;

interface Models {
  pii: GenerativeModel;
  assess: GenerativeModel;
}

let models: Models | null = null;

function getModels(): Models | null {
  const ai = getAILogic();
  if (!ai) return null;
  if (!models) {
    const mk = (schema: object) =>
      getGenerativeModel(ai, {
        mode: InferenceMode.ONLY_ON_DEVICE,
        onDeviceParams: { createOptions: EXPECTED, promptOptions: { responseConstraint: schema } },
      });
    models = { pii: mk(PII_SCHEMA), assess: mk(ASSESS_SCHEMA) };
  }
  return models;
}

/** Must be called from a user gesture if the model still needs downloading. */
export async function prepareDeviceModel(onProgress?: (p: number) => void): Promise<void> {
  const m = getModels();
  if (!m) throw new Error('Firebase is not configured');
  await m.pii.initializeDeviceModel(onProgress);
  await m.assess.initializeDeviceModel(onProgress);
}

function parse<T>(text: string): T {
  const s = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  return JSON.parse(s) as T;
}

interface DirectSession {
  prompt(text: string, opts?: { responseConstraint?: object }): Promise<string>;
  destroy(): void;
}

/**
 * Development fallback when no Firebase project is configured: talks to the
 * same Chrome built-in model directly through the Prompt API. Still 100% on
 * device. Production builds use the Firebase AI Logic path above.
 */
export function createDirectDeviceAI(): DeviceAI | null {
  const L = (globalThis as unknown as { LanguageModel?: { create(o: unknown): Promise<DirectSession> } }).LanguageModel;
  if (!L) return null;
  const run = async (prompt: string, schema: object) => {
    const session = await L.create(EXPECTED);
    try {
      return await session.prompt(prompt, { responseConstraint: schema });
    } finally {
      session.destroy();
    }
  };
  return {
    kind: 'on-device-ai',
    // Not the Firebase ONLY_ON_DEVICE path, so it never unlocks automatic cloud escalation.
    certifiesPrivacy: false,
    async detectPrivate(rawText: string) {
      const out = parse<{ items: { text: string; type: PiiType }[] }>(await run(PII_PROMPT + assertChunk(rawText), PII_SCHEMA));
      return (out.items ?? []).filter((i) => PII_TYPES.includes(i.type) && typeof i.text === 'string');
    },
    async assess(sentences: string[]) {
      const out = parse<{ sentences: { index: number; checkability: Checkability; manipulation: string[] }[] }>(
        await run(ASSESS_PROMPT + sentences.map((s, i) => `${i}. ${s}`).join('\n'), ASSESS_SCHEMA),
      );
      return out.sentences ?? [];
    },
  };
}

/** The pipeline scans long inputs in chunks; refuse (never truncate) anything larger. */
function assertChunk(text: string): string {
  if (text.length > SCAN_CHUNK_CHARS) throw new RangeError(`scan chunk too large (${text.length} chars)`);
  return text;
}

export const lastDeviceInference: { source?: string } = {};

export function createDeviceAI(): DeviceAI | null {
  const m = getModels();
  if (!m) return null;
  return {
    kind: 'on-device-ai',
    certifiesPrivacy: true,
    async detectPrivate(rawText: string) {
      const res = await m.pii.generateContent(PII_PROMPT + assertChunk(rawText));
      lastDeviceInference.source = res.response.inferenceSource;
      if (res.response.inferenceSource !== InferenceSource.ON_DEVICE) {
        // Should be impossible with ONLY_ON_DEVICE; refuse to use it if it ever happens.
        throw new Error('Inference did not run on device');
      }
      const out = parse<{ items: { text: string; type: PiiType }[] }>(res.response.text());
      return (out.items ?? []).filter((i) => PII_TYPES.includes(i.type) && typeof i.text === 'string');
    },
    async assess(sentences: string[]) {
      const prompt = ASSESS_PROMPT + sentences.map((s, i) => `${i}. ${s}`).join('\n');
      const res = await m.assess.generateContent(prompt);
      const out = parse<{ sentences: { index: number; checkability: Checkability; manipulation: string[] }[] }>(res.response.text());
      return out.sentences ?? [];
    },
  };
}
