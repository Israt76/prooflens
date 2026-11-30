// v9: conservative abstention. When the evidence adds context the claim does not share
// (time, age, scientific uncertainty, a condition, a part), no definitive verdict.
import { describe, it, expect } from 'vitest';
import { checkAgreement } from '../src/core/agreement';

type V = 'SUPPORTED' | 'FALSE' | 'MISLEADING' | 'MIXED';
const agree = (claim: string, quotes: string[], verdict: V, titles: string[] = []) => checkAgreement(claim, quotes, verdict, titles).agrees;

describe('abstains on context the claim does not share', () => {
  it('temporal context: a dated figure does not settle an undated present claim', () => {
    const q = ['In 2006, the population of Lagos was 9 million people.'];
    expect(agree('The population of Lagos is 9 million people.', q, 'SUPPORTED')).toBe(false);
    expect(agree('The population of Lagos is 15 million people.', q, 'FALSE')).toBe(false);
    expect(agree('Mount Everest is 8,849 metres tall.', ['Its elevation of 8,848.86 metres was most recently established in 2020.'], 'SUPPORTED', ['Mount Everest'])).toBe(false);
    expect(agree('Mount Everest is 8,849 metres tall.', ['Mount Everest is 8,849 metres tall.'], 'SUPPORTED')).toBe(true);
  });
  it('age restriction', () => {
    const q = ['Adults aged over 65 need 7 hours of sleep.'];
    expect(agree('Adults need 7 hours of sleep.', q, 'SUPPORTED')).toBe(false);
    expect(agree('Adults need 9 hours of sleep.', q, 'FALSE')).toBe(false);
  });
  it('scientific uncertainty', () => {
    expect(agree('Coffee drinkers live longer.', ['A 2015 study found that coffee drinkers live longer.'], 'SUPPORTED')).toBe(false);
    expect(agree('Coffee drinkers live longer.', ['A 2015 study found that coffee drinkers live longer.'], 'MISLEADING')).toBe(false);
    expect(agree('Red wine protects the heart.', ['Evidence that red wine protects the heart remains inconclusive.'], 'SUPPORTED')).toBe(false);
    expect(agree('Red wine protects the heart.', ['Evidence that red wine protects the heart remains inconclusive.'], 'FALSE')).toBe(false);
  });
  it('conditions: only / if / unless', () => {
    expect(agree('Water boils at 100 degrees Celsius.', ['Water boils at 100 degrees Celsius only at sea level.'], 'SUPPORTED')).toBe(false);
    expect(agree('Plants grow faster with music.', ['If watered daily, plants grow faster with music.'], 'SUPPORTED')).toBe(false);
    expect(agree('Bears hibernate.', ['Bears hibernate unless food is plentiful.'], 'SUPPORTED')).toBe(false);
  });
  it('partial counts: "N of the X"', () => {
    expect(agree('The island has 300 residents.', ['About 300 of the island residents live in the main village.'], 'SUPPORTED')).toBe(false);
  });
  it('established results are unaffected', () => {
    expect(agree('The Titanic sank in 1912.', ['The Titanic sank in the North Atlantic Ocean on 15 April 1912.'], 'SUPPORTED')).toBe(true);
    expect(agree('The Concorde is currently in service.', ['Concorde was in service from 1976 to 2003.'], 'FALSE')).toBe(true);
    expect(agree('Rio de Janeiro was the capital of Brazil.', ['Rio de Janeiro was the capital of Brazil until 1960, when Brasília became the capital.'], 'SUPPORTED')).toBe(true);
  });
});
