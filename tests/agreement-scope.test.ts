// v8 regression tests: populations, partial vs total counts, planned vs completed,
// reported (not endorsed) claims, and different location / entity / condition.
import { describe, it, expect } from 'vitest';
import { checkAgreement } from '../src/core/agreement';

type V = 'SUPPORTED' | 'FALSE' | 'MISLEADING' | 'MIXED';
const agree = (claim: string, quotes: string[], verdict: V, titles: string[] = []) => checkAgreement(claim, quotes, verdict, titles).agrees;

describe('different populations and subgroups', () => {
  const q = ['In humans, newborns have about 300 bones, while adults have 206 bones.'];
  it('a newborn figure does not support an adult claim; the adult figure refutes it', () => {
    expect(agree('Adults have 300 bones.', q, 'SUPPORTED')).toBe(false);
    expect(agree('Adults have 300 bones.', q, 'FALSE')).toBe(true);
    expect(agree('Adults have 206 bones.', q, 'SUPPORTED')).toBe(true);
  });
  it('a subgroup figure does not support a claim about everyone', () => {
    expect(agree('Humans have 300 bones.', q, 'SUPPORTED')).toBe(false);
    expect(agree('Humans have 300 bones.', q, 'FALSE')).toBe(false);
  });
  it('evidence about children does not refute a claim about adults', () => {
    expect(agree('Adults need 8 hours of sleep.', ['Children need 10 hours of sleep.'], 'FALSE')).toBe(false);
    expect(agree('People need 8 hours of sleep.', ['Adults need 8 hours of sleep.'], 'SUPPORTED')).toBe(false);
  });
});

describe('partial counts vs totals', () => {
  it('a part is not the total', () => {
    const q = ['The company has 2,000 employees, 500 of them in London.'];
    expect(agree('The company has 500 employees.', q, 'SUPPORTED')).toBe(false);
    expect(agree('The company has 500 employees.', q, 'FALSE')).toBe(true);
    expect(agree('The company has 2,000 employees.', q, 'SUPPORTED')).toBe(true);
  });
  it('"of the N, M are …" — M is a subset', () => {
    const q = ['Of the university\'s 40,000 students, 12,000 are graduate students.'];
    expect(agree('The university has 12,000 students.', q, 'SUPPORTED')).toBe(false);
    expect(agree('The university has 40,000 students.', q, 'SUPPORTED')).toBe(true);
  });
  it('"including" marks a part', () => {
    expect(agree('The park has 30 lakes.', ['The park has 120 lakes, including 30 glacial lakes.'], 'SUPPORTED')).toBe(false);
    expect(agree('The park has a total of 30 lakes.', ['The park has 30 lakes in its northern section.'], 'SUPPORTED')).toBe(false);
  });
});

describe('planned vs completed', () => {
  it('a schedule is not a completed event', () => {
    expect(agree('The bridge opened in 2027.', ['The bridge is scheduled to open in 2027.'], 'SUPPORTED')).toBe(false);
    expect(agree('The bridge opened in 2027.', ['The bridge is scheduled to open in 2027.'], 'FALSE')).toBe(false);
    expect(agree('The bridge opened in 2026.', ['The bridge is scheduled to open in 2027.'], 'FALSE')).toBe(false);
    expect(agree('The new stadium was completed in 2024.', ['Construction of the new stadium is planned to be completed in 2024.'], 'SUPPORTED')).toBe(false);
    expect(agree('The company opened a factory in Ohio.', ['The company announced plans to open a factory in Ohio.'], 'SUPPORTED')).toBe(false);
  });
  it('a completed event is not the same as a plan', () => {
    expect(agree('The city plans to build a new bridge.', ['The city built a new bridge in 2019.'], 'SUPPORTED')).toBe(false);
  });
  it('completed matches completed', () => {
    expect(agree('The bridge opened in 1937.', ['The bridge opened to traffic in 1937.'], 'SUPPORTED')).toBe(true);
  });
});

describe('reported or quoted claims are not endorsements', () => {
  it('a reported claim that is then debunked → FALSE, never SUPPORTED', () => {
    const q = ['Some people claim that vaccines cause autism, but this has been disproven by many studies.'];
    expect(agree('Vaccines cause autism.', q, 'SUPPORTED')).toBe(false);
    expect(agree('Vaccines cause autism.', q, 'FALSE')).toBe(true);
    const g = ['It is a popular myth that goldfish have a three-second memory.'];
    expect(agree('Goldfish have a three-second memory.', g, 'SUPPORTED')).toBe(false);
    expect(agree('Goldfish have a three-second memory.', g, 'FALSE')).toBe(true);
  });
  it('a reported claim without a verdict → neither', () => {
    const q = ['Conspiracy theorists claim that the Moon landing was faked.'];
    expect(agree('The Moon landing was faked.', q, 'SUPPORTED')).toBe(false);
    expect(agree('The Moon landing was faked.', q, 'FALSE')).toBe(false);
    const r = ['A widely circulated rumour says that Einstein failed mathematics.'];
    expect(agree('Einstein failed mathematics.', r, 'SUPPORTED')).toBe(false);
    expect(agree('Einstein failed mathematics.', r, 'FALSE')).toBe(false);
  });
});

describe('different location, entity or condition', () => {
  it('a different entity with the same head noun', () => {
    expect(agree('The Eiffel Tower is 330 metres tall.', ['The Tokyo Tower is 333 metres tall.'], 'SUPPORTED')).toBe(false);
    expect(agree('The Eiffel Tower is 330 metres tall.', ['The Tokyo Tower is 333 metres tall.'], 'FALSE')).toBe(false);
  });
  it('a figure for one location does not establish the general claim', () => {
    expect(agree('The company has 500 employees.', ['The company has 500 employees in its London office.'], 'SUPPORTED')).toBe(false);
    expect(agree('The company has 500 employees in London.', ['The company has 500 employees in Paris.'], 'SUPPORTED')).toBe(false);
  });
  it('a value under a different condition neither supports nor refutes', () => {
    const q = ['Water boils at 70 degrees Celsius at the summit of Mount Everest.'];
    expect(agree('Water boils at 100 degrees Celsius.', q, 'FALSE')).toBe(false);
    expect(agree('Water boils at 70 degrees Celsius.', q, 'SUPPORTED')).toBe(false);
    expect(agree('Light travels at about 300,000 km per second.', ['Light in a vacuum travels at exactly 299,792 kilometres per second.'], 'SUPPORTED')).toBe(false);
  });
  it('an extra place in a past event does not narrow it', () => {
    expect(agree('The Titanic sank in 1912.', ['The Titanic sank in the North Atlantic Ocean on 15 April 1912.'], 'SUPPORTED')).toBe(true);
  });
});
