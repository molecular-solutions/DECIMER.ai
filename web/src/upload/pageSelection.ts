import { LIMITS } from '../api/contract';

/**
 * Page selection for a PDF. Pages are 1-based everywhere the user (and the API's `pages` field) sees them, and kept as
 * sorted, distinct numbers.
 */

export type RangeError =
  | { code: 'empty' }
  | { code: 'syntax'; part: string }
  | { code: 'outside'; page: number; total: number }
  | { code: 'tooMany'; max: number };

export type RangeResult = { ok: true; pages: number[] } | { ok: false; error: RangeError };

/** "1-3, 7, 9-10" (or with ";" or spaces as separators, and "–" for "-") to page numbers, checked against the document. */
export function parsePageRange(text: string, total: number, max: number = LIMITS.maxPages): RangeResult {
  const parts = text
    .replace(/[‒-―−]/g, '-')
    .split(/[,;\s]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return { ok: false, error: { code: 'empty' } };
  const chosen = new Set<number>();
  for (const part of parts) {
    const match = /^(\d{1,7})(?:-(\d{1,7}))?$/.exec(part);
    if (!match) return { ok: false, error: { code: 'syntax', part } };
    const first = Number(match[1]);
    const last = match[2] === undefined ? first : Number(match[2]);
    if (first < 1 || last < first) return { ok: false, error: { code: 'syntax', part } };
    if (last > total) return { ok: false, error: { code: 'outside', page: last, total } };
    // Counted before it is built, so "1-9999999" never makes a million entries.
    if (last - first + 1 > max) return { ok: false, error: { code: 'tooMany', max } };
    for (let page = first; page <= last; page++) {
      chosen.add(page);
      if (chosen.size > max) return { ok: false, error: { code: 'tooMany', max } };
    }
  }
  return { ok: true, pages: [...chosen].sort((a, b) => a - b) };
}

/** [1, 2, 3, 7, 9, 10] to "1-3,7,9-10": the API's `pages` field. */
export function formatPageSelection(pages: readonly number[], separator = ','): string {
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  const runs: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j]! + 1) j++;
    runs.push(j > i ? `${sorted[i]}-${sorted[j]}` : String(sorted[i]));
    i = j + 1;
  }
  return runs.join(separator);
}

/** The pages from `a` to `b`, either way round (a shift-click). */
export function between(a: number, b: number): number[] {
  const low = Math.min(a, b);
  const high = Math.max(a, b);
  return Array.from({ length: high - low + 1 }, (_, i) => low + i);
}
