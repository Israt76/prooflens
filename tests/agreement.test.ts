// Logical agreement between a verdict and the verified quotes. Written before the implementation.
import { describe, it, expect } from 'vitest';
import { checkAgreement } from '../src/core/agreement';
import { validateVerification, type Passage } from '../src/core/evidence';

const agree = (claim: string, quotes: string[], verdict: 'SUPPORTED' | 'FALSE' | 'MISLEADING' | 'MIXED', titles: string[] = []) => checkAgreement(claim, quotes, verdict, titles).agrees;

describe('periods / frequencies', () => {
  it('Moon orbits Earth every day ≠ every month / 27.3 days', () => {
    expect(agree('The Moon orbits Earth every day.', ['The Moon orbits Earth once every 27.3 days, completing a cycle each month.'], 'SUPPORTED')).toBe(false);
    expect(agree('The Moon orbits Earth every day.', ['The Moon orbits Earth roughly every month.'], 'SUPPORTED')).toBe(false);
    expect(agree('The Moon orbits Earth every day.', ['The Moon orbits Earth once every 27.3 days, completing a cycle each month.'], 'FALSE')).toBe(true);
  });
  it('matching period supports', () => {
    expect(agree('Earth orbits the Sun once a year.', ['Earth orbits the Sun once every year, in about 365 days.'], 'SUPPORTED')).toBe(true);
  });
});

describe('numbers and quantities', () => {
  it('different population figures contradict', () => {
    expect(agree('Berlin has a population of 8 million people.', ['Berlin has a population of about 3.9 million inhabitants.'], 'SUPPORTED')).toBe(false);
    expect(agree('Berlin has a population of 8 million people.', ['Berlin has a population of about 3.9 million inhabitants.'], 'FALSE')).toBe(true);
  });
  it('number words are understood', () => {
    expect(agree('Octopuses have three hearts.', ['Octopuses have three hearts, two of which pump blood through the gills.'], 'SUPPORTED')).toBe(true);
    expect(agree('Octopuses have two hearts.', ['Octopuses have three hearts, two of which pump blood through the gills.'], 'SUPPORTED')).toBe(false);
  });
  it('approximately equal values support', () => {
    expect(agree('Mount Everest is 8,849 metres tall.', ['Its elevation of 8,848.86 metres was most recently established.'], 'SUPPORTED', ['Mount Everest'])).toBe(true);
    expect(agree('Mount Everest is 8,849 metres tall.', ['Its elevation of 8,848.86 metres was most recently established in 2020.'], 'SUPPORTED')).toBe(false); // no subject anywhere → not established
  });
  it('a claim number absent from the evidence cannot be SUPPORTED', () => {
    expect(agree('The bridge is 2,737 metres long.', ['The bridge is a suspension bridge spanning the strait.'], 'SUPPORTED')).toBe(false);
  });
});

describe('units', () => {
  it('same value, different unit is not support', () => {
    expect(agree('The trail is 100 kilometres long.', ['The trail is 100 miles long and crosses three counties.'], 'SUPPORTED')).toBe(false);
  });
  it('same unit, same value supports', () => {
    expect(agree('Water boils at 100 degrees Celsius at sea level.', ['At sea level, water boils at 100 degrees Celsius (212 °F).'], 'SUPPORTED')).toBe(true);
  });
});

describe('dates', () => {
  it('different founding year contradicts', () => {
    expect(agree('The university was founded in 1850.', ['The university was founded in 1876 by the state legislature.'], 'SUPPORTED')).toBe(false);
    expect(agree('The university was founded in 1850.', ['The university was founded in 1876 by the state legislature.'], 'FALSE')).toBe(true);
  });
  it('matching year supports', () => {
    expect(agree('The Titanic sank in 1912.', ['The Titanic sank in the North Atlantic Ocean on 15 April 1912.'], 'SUPPORTED')).toBe(true);
  });
});

describe('negation and factual statements', () => {
  it('evidence that negates the claim cannot SUPPORT it, but can make it FALSE', () => {
    const q = ['The Great Wall is not visible to the naked eye from low Earth orbit.'];
    expect(agree('The Great Wall of China is visible from space with the naked eye.', q, 'SUPPORTED')).toBe(false);
    expect(agree('The Great Wall of China is visible from space with the naked eye.', q, 'FALSE')).toBe(true);
  });
  it('FALSE needs an actual conflict; agreeing evidence cannot make a claim FALSE', () => {
    expect(agree('Octopuses have three hearts.', ['Octopuses have three hearts, two of which pump blood through the gills.'], 'FALSE')).toBe(false);
  });
  it('qualitative support needs the evidence to cover the claim', () => {
    expect(agree('Venus is the hottest planet in the Solar System.', ['Venus is the hottest planet in the Solar System, with a mean surface temperature of 464 °C.'], 'SUPPORTED')).toBe(true);
    expect(agree('Venus is the hottest planet in the Solar System.', ['Venus is the second planet from the Sun.'], 'SUPPORTED')).toBe(false);
  });
});

describe('integration: validateVerification downgrades disagreeing verdicts', () => {
  const P: Passage = { id: 'S1', title: 'Moon', url: 'https://en.wikipedia.org/wiki/Moon', text: 'The Moon is Earth\'s only natural satellite. The Moon orbits Earth once every 27.3 days, completing a cycle each month relative to the stars.' };
  it('SUPPORTED for “every day” becomes UNVERIFIED', () => {
    const r = validateVerification(JSON.stringify({ verdict: 'SUPPORTED', confidence: 0.9, explanation: 'The source describes the Moon orbiting Earth regularly [S1].', quotes: [{ source: 'S1', quote: 'The Moon orbits Earth once every 27.3 days, completing a cycle each month' }] }), [P], 'The Moon orbits Earth every day.');
    expect(r.verdict).toBe('UNVERIFIED');
    expect(r.explanation).toMatch(/does not agree|could not be established/i);
  });
  it('FALSE for “every day” is kept', () => {
    const r = validateVerification(JSON.stringify({ verdict: 'FALSE', confidence: 0.9, explanation: 'The source says one orbit takes 27.3 days, not one day [S1].', quotes: [{ source: 'S1', quote: 'The Moon orbits Earth once every 27.3 days, completing a cycle each month' }] }), [P], 'The Moon orbits Earth every day.');
    expect(r.verdict).toBe('FALSE');
  });
});

describe('more agreement cases', () => {
  it.each([
    ['Light in a vacuum travels at about 300,000 km per second.', ['Light in a vacuum travels at exactly 299,792 kilometres per second.'], ['Speed of light'], 'SUPPORTED', true],
    ['The Amazon rainforest produces 20% of the world\'s oxygen.', ['Scientists estimate the Amazon rainforest produces about 6 percent of the world\'s oxygen.'], ['Amazon rainforest'], 'SUPPORTED', false],
    ['The Amazon rainforest produces 20% of the world\'s oxygen.', ['Scientists estimate the Amazon rainforest produces about 6 percent of the world\'s oxygen.'], ['Amazon rainforest'], 'FALSE', true],
    ['Bats are not blind.', ['Bats are not blind; all bat species can see.'], ['Bat'], 'SUPPORTED', true],
    ['Apollo 11 landed on the Moon in 1968.', ['Apollo 11 landed on the Moon on July 20, 1969.'], ['Apollo 11'], 'SUPPORTED', false],
    ['Apollo 11 landed on the Moon in 1968.', ['Apollo 11 landed on the Moon on July 20, 1969.'], ['Apollo 11'], 'FALSE', true],
    ['An adult human has 206 bones.', ['The adult human skeleton has 206 bones.'], ['Human skeleton'], 'SUPPORTED', true],
    ['An adult human has 300 bones.', ['The adult human skeleton has 206 bones.'], ['Human skeleton'], 'SUPPORTED', false],
  ] as const)('%s → %s %s', (claim, quotes, titles, verdict, expected) => {
    expect(checkAgreement(claim, [...quotes], verdict, [...titles]).agrees).toBe(expected);
  });
});
