// Second round of general local-analysis tests, written before the changes,
// using new invented phrasings (not copied from any evaluation split).
import { describe, it, expect } from 'vitest';
import { analyzeArithmetic } from '../src/core/analyzers/arithmetic';
import { analyzeContradictions } from '../src/core/analyzers/contradictions';
import { classifyCheckability } from '../src/core/claims';

const kinds = (s: string) => analyzeArithmetic(s).map((f) => f.kind);
const contra = (xs: string[]) => [...analyzeContradictions(xs).values()].flat().some((f) => f.kind === 'CONTRADICTION');

describe('totals with a noun phrase before the total cue', () => {
  it.each([
    ['The shelter placed 30 cats and 25 dogs, 70 animals in total.', 'ARITHMETIC_ERROR'],
    ['We printed 120 flyers and 80 posters, 200 items of signage altogether.', 'ARITHMETIC_OK'],
    ['The farm sold 15 lambs, 10 goats and 5 calves, 40 young animals overall.', 'ARITHMETIC_ERROR'],
  ])('%s', (s, k) => expect(kinds(s)).toContain(k));
});

describe('contradictions across paraphrased nouns and phrasings', () => {
  it('participants vs participation', () => {
    expect(contra(['Organizers counted 800 participants at the rally.', 'A later update put participation at 2,500.'])).toBe(true);
  });
  it('"put X at N" vs "N X"', () => {
    expect(contra(['Officials put the cost of the repairs at $4 million.', 'The repairs will cost $9 million, the same officials said.'])).toBe(true);
  });
  it('consistent figures are not contradictions', () => {
    expect(contra(['Organizers counted 800 participants at the rally.', 'A later update put participation at 800.'])).toBe(false);
  });
});

describe('subjective claims', () => {
  it.each([
    'Rainy afternoons are the most relaxing part of autumn.',
    'Homemade bread beats store-bought every single time.',
    'You cannot beat a sunset at the beach.',
    'Their latest album is pure genius.',
  ])('%s → OPINION', (s) => expect(classifyCheckability(s, false)).toBe('OPINION'));
  it.each([
    'Mount Kilimanjaro is the highest mountain in Africa.',
    'The most common blood type is O positive.',
  ])('%s → FACTUAL', (s) => expect(classifyCheckability(s, false)).toBe('FACTUAL'));
});
