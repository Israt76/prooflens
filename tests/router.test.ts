import { describe, it, expect } from 'vitest';
import { routeClaim, DEFAULT_ROUTER_CONFIG, privacyRisk, FAIL_CLOSED_REASON } from '../src/core/router';
import type { Claim, Finding } from '../src/core/types';

const mk = (redacted: string, extra: Partial<Claim> = {}): Claim => ({ id: 'c', text: redacted, redacted, checkability: 'FACTUAL', findings: [], manipulation: [], piiCount: 0, ...extra });
const on = { online: true, cloudAvailable: true, privacyScanOk: true };
const err: Finding = { kind: 'ARITHMETIC_ERROR', confidence: 0.95, message: 'x' };

describe('hybrid router', () => {
  it('opinions stay on device as UNVERIFIABLE', () => {
    expect(routeClaim(mk('Jazz is fun', { checkability: 'OPINION' }), DEFAULT_ROUTER_CONFIG, on).route).toBe('UNVERIFIABLE');
  });
  it('decisive local evidence resolves on device', () => {
    const d = routeClaim(mk('Sales rose 50% from 40 to 50.', { findings: [err] }), DEFAULT_ROUTER_CONFIG, on);
    expect(d.route).toBe('LOCAL_ONLY');
    expect(d.reason).toMatch(/Nothing sent/);
  });
  it('external claims escalate with a reason', () => {
    const d = routeClaim(mk('The Great Wall of China is visible from space.'), DEFAULT_ROUTER_CONFIG, on);
    expect(d.route).toBe('CLOUD_SANITIZED');
    expect(d.reason).toMatch(/needs external evidence/);
  });
  it('claims about private people are blocked from the cloud', () => {
    const c = mk('My neighbor [PERSON_1] was arrested for fraud.');
    expect(privacyRisk(c)).toBeGreaterThan(DEFAULT_ROUTER_CONFIG.maxPrivacyRiskForCloud);
    expect(routeClaim(c, DEFAULT_ROUTER_CONFIG, on).route).toBe('UNVERIFIABLE');
  });
  it('offline, cloud-disabled (Remote Config) and no-cloud all degrade to UNVERIFIABLE', () => {
    const c = mk('Octopuses have three hearts.');
    expect(routeClaim(c, DEFAULT_ROUTER_CONFIG, { online: false, cloudAvailable: true, privacyScanOk: true }).reason).toMatch(/Offline/);
    expect(routeClaim(c, { ...DEFAULT_ROUTER_CONFIG, cloudEnabled: false }, on).reason).toMatch(/Remote Config/);
    expect(routeClaim(c, DEFAULT_ROUTER_CONFIG, { online: true, cloudAvailable: false, privacyScanOk: true }).route).toBe('UNVERIFIABLE');
  });
  it('without a certified on-device privacy scan, external claims fail closed', () => {
    const d = routeClaim(mk('Octopuses have three hearts.'), DEFAULT_ROUTER_CONFIG, { ...on, privacyScanOk: false });
    expect(d.route).toBe('UNVERIFIABLE');
    expect(d.reason.startsWith(FAIL_CLOSED_REASON)).toBe(true);
  });
  it('the local-confidence threshold is configurable', () => {
    const c = mk('Sales rose 50% from 40 to 50.', { findings: [{ ...err, confidence: 0.85 }] });
    expect(routeClaim(c, { ...DEFAULT_ROUTER_CONFIG, localConfidenceThreshold: 0.9 }, on).route).toBe('CLOUD_SANITIZED');
  });
});
