// Number parsing helpers shared by the local analyzers.

const SCALE: Record<string, number> = {
  k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9, t: 1e12, trillion: 1e12,
};

const WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100,
};

/** Source fragment matching a number like "$1,200", "3.5", "40k", "2 million", "seven". */
export const NUM = String.raw`(?:\$|€|£)?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:\s?(?:k|m|mn|bn|b|t|thousand|million|billion|trillion)\b)?|\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|hundred)\b`;

export function parseNum(raw: string): number | null {
  if (raw == null) return null;
  let s = raw.trim().toLowerCase().replace(/[$€£]/g, '');
  if (s in WORDS) return WORDS[s];
  const m = /^((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s?([a-z]+)?$/.exec(s);
  if (!m) return null;
  const base = Number(m[1].replace(/,/g, ''));
  if (!Number.isFinite(base)) return null;
  const mult = m[2] ? SCALE[m[2]] ?? 1 : 1;
  return base * mult;
}

export function fmt(n: number): string {
  if (Math.abs(n) >= 100) return Math.round(n).toLocaleString('en-US');
  return (Math.round(n * 10) / 10).toString();
}

export function approxEqual(stated: number, actual: number, absTol = 1, relTol = 0.05): boolean {
  return Math.abs(stated - actual) <= Math.max(absTol, Math.abs(actual) * relTol);
}
