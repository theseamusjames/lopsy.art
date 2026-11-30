import { describe, expect, it } from 'vitest';
import { DEFAULT_RECIPE, type QuarterTurns, type Recipe } from '@lopsy/photos-core/library/recipe';
import { effectiveFraming } from '../engine/recipe-to-adjustments';
import { applyChanges, groupResetChanges, rotateRecipe, flipRecipe } from './edit-controls';
import {
  FOCAL_PATH,
  FOCAL_READOUT,
  FOCAL_UNUSED_NOTE,
  HORIZONTAL_PATH,
  PERSPECTIVE_GROUP,
  VERTICAL_PATH,
  perspectiveChangeLabel,
  perspectiveNotes,
  perspectiveSliderChanges,
  perspectiveValues,
  seenPair,
} from './perspective-controls';

function withFraming(rotate: QuarterTurns, flipH: boolean, perspective = { vertical: 12, horizontal: -3.5, focal: 35 }, flipV = false): Recipe {
  return { ...DEFAULT_RECIPE, framing: { ...DEFAULT_RECIPE.framing, rotate, flipH, flipV, perspective } };
}

const FRAMINGS: { rotate: QuarterTurns; flipH: boolean }[] = ([0, 90, 180, 270] as QuarterTurns[]).flatMap((rotate) => [
  { rotate, flipH: false },
  { rotate, flipH: true },
]);

const control = (path: string) => {
  const found = PERSPECTIVE_GROUP.controls.find((c) => c.path === path);
  if (!found) throw new Error(`no control ${path}`);
  return found;
};

describe('the Perspective section', () => {
  it('has Vertical, Horizontal and Focal length, on the recipe’s perspective paths', () => {
    expect(PERSPECTIVE_GROUP.title).toBe('Perspective');
    expect(PERSPECTIVE_GROUP.controls.map((c) => [c.label, c.path])).toEqual([
      ['Vertical', VERTICAL_PATH],
      ['Horizontal', HORIZONTAL_PATH],
      ['Focal length', FOCAL_PATH],
    ]);
  });

  it('shows the stored values as they are with no framing', () => {
    expect(perspectiveValues(withFraming(0, false))).toEqual({ [VERTICAL_PATH]: 12, [HORIZONTAL_PATH]: -3.5, [FOCAL_PATH]: 35 });
  });

  // Worked through by hand: a quarter turn right puts the top on the right, so what widens the top widens the right.
  it('shows the values as the framed picture has them', () => {
    const seen = (rotate: QuarterTurns, flipH: boolean) => seenPair(withFraming(rotate, flipH));
    expect(seen(90, false)).toEqual({ vertical: 3.5, horizontal: 12 });
    expect(seen(180, false)).toEqual({ vertical: -12, horizontal: 3.5 });
    expect(seen(270, false)).toEqual({ vertical: -3.5, horizontal: -12 });
    expect(seen(0, true)).toEqual({ vertical: 12, horizontal: 3.5 });
  });

  it('turns Flip vertical in as the framing does', () => {
    const r = withFraming(0, false, { vertical: 12, horizontal: -3.5, focal: 35 }, true);
    expect(seenPair(r)).toEqual({ vertical: -12, horizontal: -3.5 });
  });

  for (const { rotate, flipH } of FRAMINGS) {
    describe(`rotated ${rotate}°${flipH ? ', flipped' : ''}`, () => {
      const recipe = withFraming(rotate, flipH);
      const framing = effectiveFraming(recipe.framing);

      for (const path of [VERTICAL_PATH, HORIZONTAL_PATH]) {
        const other = path === VERTICAL_PATH ? HORIZONTAL_PATH : VERTICAL_PATH;
        it(`a change to the seen ${path === VERTICAL_PATH ? 'Vertical' : 'Horizontal'} writes one stored path, and shows as set`, () => {
          const before = perspectiveValues(recipe);
          const changes = perspectiveSliderChanges(framing, path, 40.3);
          expect(Object.keys(changes)).toHaveLength(1);
          expect([VERTICAL_PATH, HORIZONTAL_PATH]).toContain(Object.keys(changes)[0]);
          const after = perspectiveValues(applyChanges(recipe, changes));
          expect(after[path]).toBe(40.3);
          expect(after[other]).toBe(before[other]);
          expect(after[FOCAL_PATH]).toBe(35);
        });
      }

      it('the two seen sliders write the two stored paths, one each', () => {
        const a = Object.keys(perspectiveSliderChanges(framing, VERTICAL_PATH, 1));
        const b = Object.keys(perspectiveSliderChanges(framing, HORIZONTAL_PATH, 1));
        expect([...a, ...b].sort()).toEqual([HORIZONTAL_PATH, VERTICAL_PATH]);
      });

      it('a seen 0 is stored as 0, never −0', () => {
        for (const path of [VERTICAL_PATH, HORIZONTAL_PATH]) {
          for (const value of Object.values(perspectiveSliderChanges(framing, path, 0))) expect(Object.is(value, 0)).toBe(true);
        }
      });

      it('the focal length is stored as set, whatever the framing', () => {
        expect(perspectiveSliderChanges(framing, FOCAL_PATH, 50)).toEqual({ [FOCAL_PATH]: 50 });
      });
    });
  }

  it('Rotate and Flip leave the stored values and move the seen ones', () => {
    const r = withFraming(0, false);
    const turned = rotateRecipe(r, true);
    expect(turned.framing.perspective).toEqual(r.framing.perspective);
    expect(perspectiveValues(turned)[HORIZONTAL_PATH]).toBe(12);
    const flipped = flipRecipe(r);
    expect(flipped.framing.perspective).toEqual(r.framing.perspective);
    expect(perspectiveValues(flipped)[HORIZONTAL_PATH]).toBe(3.5);
  });
});

describe('history labels', () => {
  it('reads as Angle does, with a sign and one decimal, the minus a true minus', () => {
    expect(perspectiveChangeLabel(control(VERTICAL_PATH), 12)).toBe('Vertical +12.0');
    expect(perspectiveChangeLabel(control(HORIZONTAL_PATH), -3.5)).toBe('Horizontal −3.5');
    expect(perspectiveChangeLabel(control(VERTICAL_PATH), 0)).toBe('Vertical 0.0');
  });

  it('gives the focal length in millimetres', () => {
    expect(perspectiveChangeLabel(control(FOCAL_PATH), 35)).toBe('Focal length 35 mm');
  });
});

describe('the focal length', () => {
  it('reads and is read in millimetres', () => {
    expect(FOCAL_READOUT.format(28)).toBe('28 mm');
    expect(FOCAL_READOUT.parse('35')).toBe(35);
    expect(FOCAL_READOUT.parse('35 mm')).toBe(35);
    expect(FOCAL_READOUT.parse('35mm')).toBe(35);
    expect(FOCAL_READOUT.parse('500')).toBe(200);
    expect(FOCAL_READOUT.parse('wide')).toBeNull();
  });

  it('is disabled, with why, while Vertical and Horizontal are both 0', () => {
    expect(perspectiveNotes(DEFAULT_RECIPE)).toEqual({ [FOCAL_PATH]: FOCAL_UNUSED_NOTE });
    expect(perspectiveNotes(withFraming(0, false, { vertical: 0, horizontal: 0, focal: 50 }))).toEqual({ [FOCAL_PATH]: FOCAL_UNUSED_NOTE });
    expect(perspectiveNotes(withFraming(0, false, { vertical: 0, horizontal: 0.1, focal: 28 }))).toEqual({});
  });
});

describe('Reset Perspective', () => {
  it('puts the three values back and nothing else', () => {
    const r: Recipe = {
      ...DEFAULT_RECIPE,
      framing: { ...DEFAULT_RECIPE.framing, rotate: 90, flipH: true, angle: 4, crop: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 }, perspective: { vertical: 12, horizontal: -3.5, focal: 35 } },
    };
    expect(groupResetChanges(r, PERSPECTIVE_GROUP, null)).toEqual({ [VERTICAL_PATH]: 0, [HORIZONTAL_PATH]: 0, [FOCAL_PATH]: 28 });
    expect(groupResetChanges(DEFAULT_RECIPE, PERSPECTIVE_GROUP, null)).toEqual({});
  });
});
