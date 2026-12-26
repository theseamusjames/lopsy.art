/**
 * How a brush marks, beyond where its dabs go and what they are seen through:
 * the part of the Brush slice whose every field is off by default. One list, so
 * that the slice, presets, brushes files and the engine take a new one from it.
 */
import type { BrushMarks } from '../../types/brush';

export const DEFAULT_BRUSH_MARKS: BrushMarks = {
  fineLines: false,
  edgeVariation: 0,
  streakiness: 0,
  dryLook: 0,
  liftPooling: 0,
  body: 0,
  push: 0,
  isWash: false,
};

const KEYS = Object.keys(DEFAULT_BRUSH_MARKS) as Array<keyof BrushMarks>;

export function isBrushMarkKey(key: string): key is keyof BrushMarks {
  return key in DEFAULT_BRUSH_MARKS;
}

/** A percentage in range, or whether it is `true`; what makes no sense is off. */
export function clampBrushMark<K extends keyof BrushMarks>(key: K, value: unknown): BrushMarks[K] {
  if (typeof DEFAULT_BRUSH_MARKS[key] === 'boolean') return (value === true) as BrushMarks[K];
  return (typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0) as BrushMarks[K];
}

/** All of them, from what a preset or a file says. */
export function brushMarksOf(said: Partial<BrushMarks>): BrushMarks {
  return Object.fromEntries(KEYS.map((key) => [key, clampBrushMark(key, said[key])])) as unknown as BrushMarks;
}

/** Those that are on, in range: what a preset or a file has to say. */
export function brushMarksSaid(marks: Partial<BrushMarks>): Partial<BrushMarks> {
  return Object.fromEntries(Object.entries(brushMarksOf(marks)).filter(([, value]) => Boolean(value)));
}
