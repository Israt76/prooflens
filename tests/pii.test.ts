import { describe, it, expect } from 'vitest';
import { detectDeterministic, luhnValid, ssnValid, ibanValid } from '../src/core/pii';

const types = (t: string) => detectDeterministic(t).map((s) => `${s.type}:${s.text}`);

describe('validators', () => {
  it('Luhn accepts test cards and rejects near-misses', () => {
    expect(luhnValid('4111 1111 1111 1111')).toBe(true);
    expect(luhnValid('5555-5555-5555-4444')).toBe(true);
    expect(luhnValid('4111 1111 1111 1112')).toBe(false);
    expect(luhnValid('0000000000000000')).toBe(false);
  });
  it('SSN rules', () => {
    expect(ssnValid('123-45-6789')).toBe(true);
    expect(ssnValid('000-12-3456')).toBe(false);
    expect(ssnValid('666-12-3456')).toBe(false);
    expect(ssnValid('912-12-3456')).toBe(false);
  });
  it('IBAN mod-97', () => {
    expect(ibanValid('GB82 WEST 1234 5698 7654 32')).toBe(true);
    expect(ibanValid('GB82 WEST 1234 5698 7654 33')).toBe(false);
  });
});

describe('deterministic detectors', () => {
  it('finds contact details', () => {
    const t = 'Email jane.doe@examplemail.com or call (973) 555-0142 / +44 20 7946 0958.';
    expect(types(t)).toEqual(expect.arrayContaining(['EMAIL:jane.doe@examplemail.com', 'PHONE:(973) 555-0142', 'PHONE:+44 20 7946 0958']));
  });
  it('finds IDs, cards, DOB, addresses', () => {
    const t = 'SSN 123-45-6789, card 4111 1111 1111 1111, DOB: 04/12/1986, MRN: 88231907, lives at 14 Maple Street, Montclair NJ 07042.';
    const got = types(t);
    expect(got).toEqual(expect.arrayContaining(['SSN:123-45-6789', 'CARD:4111 1111 1111 1111', 'DOB:04/12/1986', 'ACCOUNT:88231907', 'ADDRESS:14 Maple Street, Montclair NJ 07042']));
  });
  it('finds context-anchored names and propagates mentions', () => {
    const got = types('From: Laura Chen\nThanks!\nLaura Chen');
    expect(got.filter((g) => g === 'PERSON:Laura Chen')).toHaveLength(2);
    expect(types('My neighbor Tom Becker was arrested.')).toContain('PERSON:Tom Becker');
    expect(types("Sent from Kevin O'Brien's phone")).toContain("PERSON:Kevin O'Brien");
    expect(types('Forwarded by @mike_r88: hello')).toContain('HANDLE:@mike_r88');
  });
  it('does not flag statistics, years, money or public facts', () => {
    expect(detectDeterministic('About 2,400,000 people voted in 2022, up 3.5% to $1,200 per household.')).toHaveLength(0);
    expect(detectDeterministic('The Great Wall of China is not visible from space.')).toHaveLength(0);
    expect(detectDeterministic('Water boils at 100 degrees Celsius at sea level.')).toHaveLength(0);
  });
});
