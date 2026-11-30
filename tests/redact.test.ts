import { describe, it, expect } from 'vitest';
import { detectDeterministic } from '../src/core/pii';
import { redact, restore } from '../src/core/redact';

describe('redaction', () => {
  it('uses consistent placeholders and restores locally', () => {
    const t = 'From: Jane Doe <jane@ex.example>. Jane Doe says hi. Call 973-555-0142.';
    const r = redact(t, detectDeterministic(t));
    expect(r.redacted).not.toContain('Jane');
    expect(r.redacted).not.toContain('555');
    expect(r.redacted.match(/\[PERSON_1\]/g)).toHaveLength(2);
    expect(restore(r.redacted, r.map)).toBe(t);
  });
  it('counts by type', () => {
    const t = 'a@b.example and c@d.example';
    const r = redact(t, detectDeterministic(t));
    expect(r.counts.EMAIL).toBe(2);
  });
});
