// v7 regression tests: quantifiers, modality, current vs former, MIXED / MISLEADING.
// Whenever agreement is uncertain the checker must not agree (→ UNVERIFIED).
import { describe, it, expect } from 'vitest';
import { checkAgreement } from '../src/core/agreement';

type V = 'SUPPORTED' | 'FALSE' | 'MISLEADING' | 'MIXED';
const agree = (claim: string, quotes: string[], verdict: V, titles: string[] = []) => checkAgreement(claim, quotes, verdict, titles).agrees;

describe('all vs some', () => {
  it('"most" evidence cannot support an "all" claim, and does not refute it either', () => {
    const q = ['Most bats eat insects, but some species eat fruit.'];
    expect(agree('All bats eat insects.', q, 'SUPPORTED')).toBe(false);
    expect(agree('All bats eat insects.', q, 'FALSE')).toBe(false);
    expect(agree('All bats eat insects.', q, 'MISLEADING')).toBe(true);
  });
  it('"not all" refutes "all"', () => {
    const q = ['Not all snakes are venomous; most species are harmless.'];
    expect(agree('All snakes are venomous.', q, 'SUPPORTED')).toBe(false);
    expect(agree('All snakes are venomous.', q, 'FALSE')).toBe(true);
  });
  it('stronger evidence supports a weaker claim, not the reverse', () => {
    expect(agree('Some bats eat fruit.', ['Many bats eat fruit and nectar.'], 'SUPPORTED')).toBe(true);
    expect(agree('Most bats eat fruit.', ['Some bats eat fruit.'], 'SUPPORTED')).toBe(false);
    expect(agree('Bats eat fruit.', ['Some bats eat fruit.'], 'SUPPORTED')).toBe(false);
    expect(agree('All planets in the Solar System orbit the Sun.', ['All planets in the Solar System orbit the Sun.'], 'SUPPORTED')).toBe(true);
    expect(agree('All planets orbit the Sun.', ['All planets in the Solar System orbit the Sun.'], 'SUPPORTED')).toBe(false); // narrower scope
  });
  it('"in every country" is not supported by "in most countries"', () => {
    expect(agree('Electric cars are cheaper to run in every country.', ['Electric cars are cheaper to run in most countries.'], 'SUPPORTED')).toBe(false);
  });
  it('"some … not" does not refute a generic claim', () => {
    expect(agree('Snakes are venomous.', ['Some snakes are not venomous.'], 'FALSE')).toBe(false);
  });
});

describe('will vs may', () => {
  it('a possibility does not support a certainty, nor refute it', () => {
    expect(agree('Coffee causes insomnia.', ['Coffee may cause insomnia.'], 'SUPPORTED')).toBe(false);
    expect(agree('Coffee causes insomnia.', ['Coffee may cause insomnia.'], 'FALSE')).toBe(false);
    expect(agree('Coffee causes insomnia.', ['Coffee may not cause insomnia.'], 'FALSE')).toBe(false);
  });
  it('a certainty supports a possibility', () => {
    expect(agree('Coffee may cause insomnia.', ['Coffee causes insomnia.'], 'SUPPORTED')).toBe(true);
  });
  it('a projection does not support "will"', () => {
    const q = ['Sea levels are projected to rise by up to 1 metre by 2100.'];
    expect(agree('Sea levels will rise by 1 metre by 2100.', q, 'SUPPORTED')).toBe(false);
    expect(agree('Sea levels will rise by 1 metre by 2100.', q, 'FALSE')).toBe(false);
  });
});

describe('current vs former', () => {
  const rio = ['Rio de Janeiro was the capital of Brazil until 1960, when Brasília became the capital.'];
  it('a former capital is not the current capital', () => {
    expect(agree('Rio de Janeiro is the capital of Brazil.', rio, 'SUPPORTED')).toBe(false);
    expect(agree('Rio de Janeiro is the capital of Brazil.', rio, 'FALSE')).toBe(true);
    expect(agree('Rio de Janeiro was the capital of Brazil.', rio, 'SUPPORTED')).toBe(true);
  });
  it('"formerly" and ended periods', () => {
    const pluto = ['Pluto was formerly classified as the ninth planet; it is now a dwarf planet.'];
    expect(agree('Pluto is a planet.', pluto, 'SUPPORTED')).toBe(false);
    expect(agree('Pluto is a planet.', pluto, 'FALSE')).toBe(true);
    expect(agree('Pluto was classified as a planet.', pluto, 'SUPPORTED')).toBe(true);
    expect(agree('The Concorde is currently in service.', ['Concorde was in service from 1976 to 2003.'], 'SUPPORTED')).toBe(false);
    expect(agree('The Concorde is currently in service.', ['Concorde was in service from 1976 to 2003.'], 'FALSE')).toBe(true);
  });
  it('a past description does not establish "currently"', () => {
    expect(agree('The lighthouse is currently operational.', ['The lighthouse was operational in 1990.'], 'SUPPORTED')).toBe(false);
  });
});

describe('MIXED and MISLEADING need real support for them', () => {
  const oct = ['Octopuses have three hearts, two of which pump blood through the gills.'];
  it('fully supporting evidence is not MIXED or MISLEADING', () => {
    expect(agree('Octopuses have three hearts.', oct, 'MIXED')).toBe(false);
    expect(agree('Octopuses have three hearts.', oct, 'MISLEADING')).toBe(false);
  });
  it('pure contradiction is not MISLEADING or MIXED', () => {
    const q = ['It is a common misconception that bats are blind.'];
    expect(agree('Bats are blind.', q, 'MISLEADING')).toBe(false);
    expect(agree('Bats are blind.', q, 'MIXED')).toBe(false);
  });
  it('one part right, one part wrong is MIXED', () => {
    expect(agree('Octopuses have three hearts and two brains.', ['Octopuses have three hearts and nine brains.'], 'MIXED')).toBe(true);
  });
  it('keyword overlap alone is neither', () => {
    expect(agree('Venus is the hottest planet in the Solar System.', ['Venus is the second planet from the Sun.'], 'MISLEADING')).toBe(false);
    expect(agree('Venus is the hottest planet in the Solar System.', ['Venus is the second planet from the Sun.'], 'MIXED')).toBe(false);
  });
  it('a hedged source makes a certain claim MISLEADING, not SUPPORTED', () => {
    expect(agree('Coffee causes insomnia.', ['Coffee may cause insomnia.'], 'MISLEADING')).toBe(true);
  });
});
