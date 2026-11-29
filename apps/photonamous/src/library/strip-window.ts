/**
 * The arithmetic of a strip's window (app/use-strip-window.ts): the items
 * it is told are in or near view, as one span of places. Pure.
 */

import type { ReadView } from './read-queue';

/** The smallest span holding every index, both ends inclusive; null for none. */
export function spanOf(indices: Iterable<number>): ReadView | null {
  let first = Number.POSITIVE_INFINITY;
  let last = Number.NEGATIVE_INFINITY;
  for (const index of indices) {
    if (index < first) first = index;
    if (index > last) last = index;
  }
  return first <= last ? { first, last } : null;
}

export function isWithin(index: number, span: ReadView | null): boolean {
  return span !== null && index >= span.first && index <= span.last;
}

export function isSameSpan(a: ReadView | null, b: ReadView | null): boolean {
  if (a === null || b === null) return a === b;
  return a.first === b.first && a.last === b.last;
}
