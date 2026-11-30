// v6 regression tests: independently reproduced evidence-validation failures.
// Keyword and number overlap alone must never establish a definitive verdict.
import { describe, it, expect } from 'vitest';
import { checkAgreement } from '../src/core/agreement';

type V = 'SUPPORTED' | 'FALSE' | 'MISLEADING' | 'MIXED';
const agree = (claim: string, quotes: string[], verdict: V, titles: string[] = []) => checkAgreement(claim, quotes, verdict, titles).agrees;

describe('1 · reversed subject / object', () => {
  it('Sun orbits Earth is not supported by "Earth orbits the Sun", and is FALSE', () => {
    const q = ['The Earth orbits the Sun once every year.'];
    expect(agree('The Sun orbits the Earth.', q, 'SUPPORTED')).toBe(false);
    expect(agree('The Sun orbits the Earth.', q, 'FALSE')).toBe(true);
    expect(agree('The Earth orbits the Sun.', q, 'SUPPORTED')).toBe(true);
  });
  it('reversed battle outcome', () => {
    const q = ['Wellington defeated Napoleon at the Battle of Waterloo in 1815.'];
    expect(agree('Napoleon defeated Wellington at Waterloo.', q, 'SUPPORTED')).toBe(false);
    expect(agree('Napoleon defeated Wellington at Waterloo.', q, 'FALSE')).toBe(true);
    expect(agree('Wellington defeated Napoleon at Waterloo.', q, 'SUPPORTED')).toBe(true);
  });
  it('passive voice keeps the roles straight', () => {
    expect(agree('Shakespeare wrote Hamlet.', ['Hamlet was written by William Shakespeare around 1600.'], 'SUPPORTED')).toBe(true);
    expect(agree('Hamlet wrote Shakespeare.', ['Hamlet was written by William Shakespeare around 1600.'], 'SUPPORTED')).toBe(false);
    expect(agree('The Earth is orbited by the Moon.', ['The Moon orbits Earth once every 27.3 days.'], 'SUPPORTED')).toBe(true);
    expect(agree('The Moon is orbited by the Earth.', ['The Moon orbits Earth once every 27.3 days.'], 'SUPPORTED')).toBe(false);
  });
  it('a different subject is not the same fact', () => {
    expect(agree('Sydney is the capital of Australia.', ['Canberra is the capital city of Australia.'], 'SUPPORTED')).toBe(false);
  });
});

describe('2 · reversed comparisons', () => {
  it('same direction, swapped entities', () => {
    expect(agree('Jupiter is larger than Saturn.', ['Saturn is smaller than Jupiter.'], 'SUPPORTED')).toBe(true);
    expect(agree('Jupiter is larger than Saturn.', ['Saturn is larger than Jupiter.'], 'SUPPORTED')).toBe(false);
    expect(agree('Jupiter is larger than Saturn.', ['Saturn is larger than Jupiter.'], 'FALSE')).toBe(true);
  });
  it('opposite direction, same order', () => {
    expect(agree('Jupiter is larger than Saturn.', ['Jupiter is smaller than Saturn.'], 'SUPPORTED')).toBe(false);
    expect(agree('Mercury is hotter than Venus.', ['Venus is hotter than Mercury, despite being farther from the Sun.'], 'SUPPORTED')).toBe(false);
    expect(agree('Mercury is hotter than Venus.', ['Venus is hotter than Mercury, despite being farther from the Sun.'], 'FALSE')).toBe(true);
  });
  it('a comparison in a different dimension proves nothing', () => {
    expect(agree('Mercury is hotter than Venus.', ['Venus is larger than Mercury.'], 'SUPPORTED')).toBe(false);
    expect(agree('Mercury is hotter than Venus.', ['Venus is larger than Mercury.'], 'FALSE')).toBe(false);
  });
  it('no comparison in the evidence → not established', () => {
    expect(agree('Jupiter is larger than Saturn.', ['Jupiter is the largest planet in the Solar System.'], 'SUPPORTED')).toBe(false);
  });
});

describe('3 · numbers bound to the wrong date or entity', () => {
  const q = ['The population of Lagos was 9 million people in 2006 and 15 million in 2020.'];
  it('a number from another year cannot support the claim', () => {
    expect(agree('The population of Lagos was 15 million people in 2006.', q, 'SUPPORTED')).toBe(false);
    expect(agree('The population of Lagos was 15 million people in 2006.', q, 'FALSE')).toBe(true);
    expect(agree('The population of Lagos was 15 million people in 2020.', q, 'SUPPORTED')).toBe(true);
  });
  it('an undated number with two dated values is ambiguous', () => {
    expect(agree('The population of Lagos is 15 million people.', q, 'SUPPORTED')).toBe(false);
    expect(agree('The population of Lagos is 15 million people.', q, 'FALSE')).toBe(false);
  });
  it('a number belonging to another entity', () => {
    const g = ['Germany has 67 million people, France 68 million people.'];
    expect(agree('France has 67 million people.', g, 'SUPPORTED')).toBe(false);
    expect(agree('France has 67 million people.', g, 'FALSE')).toBe(true);
    expect(agree('Germany has 67 million people.', g, 'SUPPORTED')).toBe(true);
  });
  it('a year belonging to another event', () => {
    const b = ['Construction began in 1933, and the bridge opened in 1937.'];
    expect(agree('The bridge opened in 1933.', b, 'SUPPORTED')).toBe(false);
    expect(agree('The bridge opened in 1933.', b, 'FALSE')).toBe(true);
    expect(agree('The bridge opened in 1937.', b, 'SUPPORTED')).toBe(true);
  });
});

describe('4 · exact quantities have no tolerance', () => {
  it('counts must match exactly', () => {
    expect(agree('An adult human has 205 bones.', ['The adult human skeleton has 206 bones.'], 'SUPPORTED')).toBe(false);
    expect(agree('An adult human has 205 bones.', ['The adult human skeleton has 206 bones.'], 'FALSE')).toBe(true);
    expect(agree('The United States has 49 states.', ['The United States has 50 states.'], 'SUPPORTED')).toBe(false);
  });
  it('stated precision and approximations are respected', () => {
    expect(agree('Mount Everest is 8,849 metres tall.', ['Its elevation of 8,848.86 metres was most recently established.'], 'SUPPORTED', ['Mount Everest'])).toBe(true);
    expect(agree('Mount Everest is 8,800 metres tall.', ['Its elevation of 8,848.86 metres was most recently established.'], 'SUPPORTED', ['Mount Everest'])).toBe(false);
    expect(agree('Light in a vacuum travels at about 300,000 km per second.', ['Light in a vacuum travels at exactly 299,792 kilometres per second.'], 'SUPPORTED')).toBe(true);
  });
  it('bounds', () => {
    expect(agree('The Amazon River is more than 6,000 km long.', ['The Amazon River is about 6,400 km long.'], 'SUPPORTED')).toBe(true);
    expect(agree('The Amazon River is more than 7,000 km long.', ['The Amazon River is about 6,400 km long.'], 'SUPPORTED')).toBe(false);
    expect(agree('The Amazon River is 6,400 km long.', ['The Amazon River is more than 6,000 km long.'], 'SUPPORTED')).toBe(false); // a bound does not pin a value
  });
});

describe('5 · negation scope', () => {
  it('negation in another clause does not flip the claim', () => {
    expect(agree('Octopuses have three hearts.', ['Octopuses do not have bones; they have three hearts.'], 'SUPPORTED')).toBe(true);
    expect(agree('Octopuses have three hearts.', ['Octopuses do not have bones; they have three hearts.'], 'FALSE')).toBe(false);
    expect(agree('Penguins are excellent swimmers.', ['Penguins, which cannot fly, are excellent swimmers.'], 'SUPPORTED')).toBe(true);
    expect(agree('The Moon orbits Earth every 27.3 days.', ['The Moon has no atmosphere and orbits Earth every 27.3 days.'], 'SUPPORTED')).toBe(true);
  });
  it('negation scoped to the matching clause', () => {
    const q = ['The Great Wall is not visible from the Moon, but it is visible from low Earth orbit.'];
    expect(agree('The Great Wall of China is visible from low Earth orbit.', q, 'SUPPORTED')).toBe(true);
    expect(agree('The Great Wall of China is visible from the Moon.', q, 'SUPPORTED')).toBe(false);
    expect(agree('The Great Wall of China is visible from the Moon.', q, 'FALSE')).toBe(true);
  });
  it('"it is a misconception that" negates what follows', () => {
    expect(agree('Bats are blind.', ['It is a common misconception that bats are blind.'], 'SUPPORTED')).toBe(false);
    expect(agree('Bats are blind.', ['It is a common misconception that bats are blind.'], 'FALSE')).toBe(true);
  });
});

describe('keyword and number overlap alone never decide', () => {
  it('same words and numbers without the relation → UNVERIFIED', () => {
    expect(agree('Water boils at 100 degrees Celsius at sea level.', ['Water at 100 degrees Celsius and sea level pressure is used in sterilisation.'], 'SUPPORTED')).toBe(false);
    expect(agree('Marie Curie won the Nobel Prize in 1903.', ['The 1903 Nobel Prize list is long; Marie Curie is a famous physicist.'], 'SUPPORTED')).toBe(false);
  });
  it('a keyword-salad contradiction is not a FALSE', () => {
    expect(agree('Marie Curie won the Nobel Prize in 1903.', ['Marie Curie gave a lecture in 1911 about the Nobel Prize.'], 'FALSE')).toBe(false);
  });
});

describe('comparisons of quantities and plural subjects', () => {
  it('"more emissions than" vs "lower emissions than"', () => {
    const claim = 'Electric cars produce more lifetime emissions than gasoline cars.';
    const q = ['Over their lifetime, electric cars produce lower emissions than gasoline cars in most countries.'];
    expect(agree(claim, q, 'SUPPORTED')).toBe(false);
    expect(agree(claim, q, 'FALSE')).toBe(true);
    expect(agree('Electric cars produce fewer lifetime emissions than gasoline cars.', ['Electric cars produce lower lifetime emissions than gasoline cars.'], 'SUPPORTED')).toBe(true);
  });
  it('plural subject with a base-form verb', () => {
    expect(agree('Bats eat insects.', ['Most bats eat insects, which they catch in flight.'], 'SUPPORTED')).toBe(true);
    expect(agree('Insects eat bats.', ['Most bats eat insects, which they catch in flight.'], 'SUPPORTED')).toBe(false);
  });
});
