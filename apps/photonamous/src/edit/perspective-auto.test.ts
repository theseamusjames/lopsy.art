import { describe, expect, it } from 'vitest';
import type { Recipe } from '@lopsy/photos-core/library/recipe';
import type { AreaFrame } from '../engine/areas';
import { geometryToSource, storedPerspective, tiltOf, type Homography } from '../engine/perspective';
import type { DetectedFamily, Detection } from '../engine/perspective-auto';
import { HORIZONTAL_PATH, VERTICAL_PATH } from './perspective-controls';
import { AUTO_CHOICES, AUTO_LABEL, solveAutoPerspective } from './perspective-auto';
import { recipeOf } from '@lopsy/photos-core/test-support/recipe';

import { loadEngineForTests } from '../engine/engine-for-tests';

// The frame geometry is the engine's (lopsy_core::frame_geometry): its module, loaded before the cases are built.
await loadEngineForTests();

type Vec3 = readonly [number, number, number];

// A portrait original turned a quarter: the framed photo is 1200 × 800.
const FRAME: AreaFrame = { framing: { rotate: 90, flipH: false }, angle: 0, sourceWidth: 800, sourceHeight: 1200, cropX: 0, cropY: 0 };
const FRAMED = { width: 1200, height: 800 };
const RECIPE: Recipe = recipeOf({ framing: { rotate: 90 } });

function times(m: Homography, v: Vec3): Vec3 {
  return [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
}

function toUnit(p: Vec3): Vec3 {
  const r = Math.hypot(FRAMED.width, FRAMED.height) / 2;
  const v: Vec3 = [(p[0] - (FRAMED.width / 2) * p[2]) / r, (p[1] - (FRAMED.height / 2) * p[2]) / r, p[2]];
  const n = Math.hypot(...v) * (v[2] < 0 ? -1 : 1);
  return [v[0] / n, v[1] / n, v[2] / n];
}

/** Uprights on F that the seen Vertical `vertical` (and Straighten `angle`) make upright. */
function uprights(vertical: number, angle: number, over: Partial<DetectedFamily> = {}): DetectedFamily {
  const toF = geometryToSource(tiltOf({ vertical, horizontal: 0, focal: 28 }, { rotate: 0, flipH: false }), angle, FRAMED);
  return { point: toUnit(times(toF, [0, 1, 0])), count: 80, lines: 30, support: 5, share: 0.9, spread: 1.2, leans: [2, -2], sigmas: [0.05, 0.05], ...over };
}

function found(vertical: DetectedFamily | null, horizontal: DetectedFamily | null = null): Detection {
  return { segments: 150, vertical, horizontal };
}

describe('solveAutoPerspective', () => {
  it('stores the seen Vertical where the framing keeps it, sets the angle, and says what it set', () => {
    const outcome = solveAutoPerspective(found(uprights(20, -1.2)), FRAME, RECIPE, 'upright');
    if (outcome.kind !== 'solved') throw new Error(outcome.kind);
    const stored = storedPerspective({ vertical: 20, horizontal: 0 }, { rotate: 90, flipH: false });
    // After a quarter turn the seen Vertical is the stored Horizontal.
    expect(stored.vertical).toBe(0);
    expect(outcome.changes[HORIZONTAL_PATH]).toBeCloseTo(stored.horizontal, 1);
    expect(outcome.changes[VERTICAL_PATH]).toBeUndefined();
    expect(outcome.changes['framing.angle']).toBeCloseTo(-1.2, 1);
    expect(outcome.message).toBe('Perspective set automatically: Vertical +20.0, Horizontal 0.0, Angle −1.2.');
  });

  it('says when a slight lean is corrected in part, and which lines it left out', () => {
    const outcome = solveAutoPerspective(found(uprights(4, 0, { leans: [0.45, -0.2] }), null), FRAME, RECIPE, 'both');
    if (outcome.kind !== 'solved') throw new Error(outcome.kind);
    expect(outcome.message).toContain('The lines leaned only slightly, so they are corrected in part.');
    expect(outcome.message).toContain('No clear level lines were found, so they are left as they were.');
  });

  it('changes nothing for uprights that already stand, and says so', () => {
    expect(solveAutoPerspective(found(uprights(0.5, 0, { leans: [0.1, -0.1] })), FRAME, RECIPE, 'upright')).toEqual({
      kind: 'unchanged',
      message: 'The uprights are already upright, so nothing was changed.',
    });
  });

  it('refuses gracefully when it finds no clear lines, with why where there is one', () => {
    expect(solveAutoPerspective(found(null), FRAME, RECIPE, 'both')).toEqual({ kind: 'refused', message: 'No clear upright or level lines found.' });
    expect(solveAutoPerspective(found(null), FRAME, RECIPE, 'level')).toEqual({ kind: 'refused', message: 'No clear level lines found.' });
    expect(solveAutoPerspective(found(uprights(10, 0, { sigmas: [0.9, 0.2] })), FRAME, RECIPE, 'upright')).toEqual({
      kind: 'refused',
      message: 'No clear upright lines found: the lines in the photo do not agree closely enough to correct by.',
    });
  });

  it('offers three choices, and names its history step', () => {
    expect(AUTO_CHOICES.map((c) => c.mode)).toEqual(['upright', 'level', 'both']);
    expect(AUTO_LABEL).toBe('Perspective: auto');
  });
});
