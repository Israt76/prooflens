import { describe, it, expect } from 'vitest';
import { assertClean, buildSanitizedPayload, PrivacyViolation } from '../src/core/payload';
import { buildCloudPrompt } from '../src/core/cloudProtocol';
import type { Claim } from '../src/core/types';

const claim = (redacted: string): Claim => ({ id: 'c1', text: redacted, redacted, checkability: 'FACTUAL', findings: [], manipulation: [], piiCount: 0 });

describe('privacy guard (fail-closed)', () => {
  it('throws when a private value appears verbatim or case-shifted', () => {
    expect(() => assertClean('hello JANE DOE', ['Jane Doe'])).toThrow(PrivacyViolation);
  });
  it('throws when the digits of a private number appear with different formatting', () => {
    expect(() => assertClean('call 9735550142 now', ['(973) 555-0142'])).toThrow(PrivacyViolation);
  });
  it('throws when detectors find PII the redactor missed', () => {
    expect(() => assertClean('mail me at someone@else.example', [])).toThrow(PrivacyViolation);
    expect(() => assertClean('card 4111 1111 1111 1111', [])).toThrow(PrivacyViolation);
  });
  it('accepts placeholders and public facts', () => {
    expect(() => assertClean('[PERSON_1] says the Great Wall is visible from space', ['Jane Doe'])).not.toThrow();
  });
  it('buildSanitizedPayload refuses an unredacted claim', () => {
    expect(() => buildSanitizedPayload(claim('Jane Doe says vaccines cause autism'), [], ['Jane Doe'])).toThrow(PrivacyViolation);
  });
  it('payload is frozen and contains only redacted text', () => {
    const p = buildSanitizedPayload(claim('[PERSON_1] says vaccines cause autism'), ['context [EMAIL_1]'], ['Jane Doe', 'jane@x.example']);
    expect(Object.isFrozen(p)).toBe(true);
    expect(p.placeholders).toEqual(['[PERSON_1]']);
    const prompt = buildCloudPrompt(p);
    expect(prompt).not.toContain('Jane');
    expect(() => assertClean(prompt.replace(/\[[A-Z_]+_\d+\]/g, ' '), [])).not.toThrow();
  });
});
