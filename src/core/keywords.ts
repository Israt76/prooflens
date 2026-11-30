// Keyword utilities shared by evidence retrieval, validation and agreement checks.

export const STOP = new Set(
  'a an the and or but of in on at to for from by with without is are was were be been being it its this that these those as than then so such can could would should will may might must do does did not no yes all any every each more most less least very just only also into over under about after before because while if when where which who whom whose what how why there their they them we our you your he she his her i me my us said says say claims claim according some many much few have has had get gets got make makes made'.split(' '),
);

/** Content keywords of a sanitized claim (placeholders and stop words removed). */
export function claimKeywords(text: string): string[] {
  const words = text
    .replace(/\[[A-Z_]+_\d+\]/g, ' ')
    .toLowerCase()
    .replace(/[^a-z0-9%\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w));
  return [...new Set(words)];
}


export function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[‘’“”"'`]/g, '')
    .replace(/[^a-z0-9%.,\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const stem = (w: string) => w.replace(/(?:ies|es|s|ed|ing)$/, '');

/** Share of claim keywords that occur in `text` (by crude stem). */
export function keywordOverlap(keywords: string[], text: string): number {
  if (!keywords.length) return 0;
  const t = norm(text);
  return keywords.filter((k) => t.includes(stem(k))).length / keywords.length;
}

export function isRelevant(keywords: string[], text: string): boolean {
  const hits = keywords.filter((k) => norm(text).includes(stem(k))).length;
  return hits >= Math.min(2, keywords.length) && hits / Math.max(keywords.length, 1) >= 0.34;
}

