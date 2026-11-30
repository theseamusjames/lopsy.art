/**
 * The guides tool's lines (pure): at most two of each kind, a third of a
 * kind replacing the older of that kind; the last drawn removed by
 * Backspace; Apply once a kind has two; and the sentence its bar shows.
 */

import { guideKind, type GuideKind, type Point } from '../../engine/perspective';
import type { DrawnGuide } from '../perspective-guides';

/** A line shorter than this on screen, in CSS pixels, is taken for a slip and left out. */
export const MIN_GUIDE_PX = 20;

/** Lines of one kind the solve takes: two, which meet where that kind's lines vanish. */
export const PER_KIND = 2;

export function isLongEnough(a: Point, b: Point): boolean {
  return Math.hypot(b.x - a.x, b.y - a.y) >= MIN_GUIDE_PX;
}

/**
 * The lines with one more, drawn from `a` to `b` (document pixels) and
 * classed by how it lies: a third of its kind takes the place of the
 * older one, so the newest two of each kind are kept, in the order drawn.
 */
export function addGuide(guides: readonly DrawnGuide[], a: Point, b: Point): readonly DrawnGuide[] {
  const kind = guideKind(a, b);
  const ofKind = guides.filter((g) => g.kind === kind);
  const oldest = ofKind.length >= PER_KIND ? ofKind[0] : undefined;
  return [...guides.filter((g) => g !== oldest), { a, b, kind }];
}

/** The lines without the last one drawn. */
export function removeLast(guides: readonly DrawnGuide[]): readonly DrawnGuide[] {
  return guides.slice(0, -1);
}

export function guideCounts(guides: readonly DrawnGuide[]): Readonly<Record<GuideKind, number>> {
  return {
    vertical: guides.filter((g) => g.kind === 'vertical').length,
    horizontal: guides.filter((g) => g.kind === 'horizontal').length,
  };
}

/** Apply needs a pair of one kind at least. */
export function canApply(guides: readonly DrawnGuide[]): boolean {
  const counts = guideCounts(guides);
  return counts.vertical === PER_KIND || counts.horizontal === PER_KIND;
}

export const GUIDES_START =
  'Draw two lines along things that should be upright, two along things that should be level, or both.';

/** What the bar says for the lines drawn so far: how many of each, and what to do next. */
export function guidesSentence(guides: readonly DrawnGuide[]): string {
  const { vertical: v, horizontal: h } = guideCounts(guides);
  if (v === 0 && h === 0) return GUIDES_START;
  const counts = [v > 0 ? `${v} upright` : '', h > 0 ? `${h} level` : ''].filter(Boolean).join(', ');
  const isReady = v === PER_KIND || h === PER_KIND;
  const single: GuideKind | null = v === 1 ? 'vertical' : h === 1 ? 'horizontal' : null;
  const word = (kind: GuideKind) => (kind === 'vertical' ? 'upright' : 'level');
  if (v === 1 && h === 1) return `${counts}: draw another upright or level line.`;
  if (single && !isReady) return `${counts}: draw another ${word(single)} line.`;
  if (single && isReady) return `${counts}: draw another ${word(single)} line, or Apply without it.`;
  if (v === PER_KIND && h === PER_KIND) return `${counts}: Apply. A new line takes the place of the older one of its kind.`;
  const other: GuideKind = v === PER_KIND ? 'horizontal' : 'vertical';
  return `${counts}: Apply, or draw two ${word(other)} lines as well.`;
}
