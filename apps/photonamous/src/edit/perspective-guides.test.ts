import { describe, expect, it } from 'vitest';
import type { QuarterTurns, Recipe } from '@lopsy/photos-core/library/recipe';
import type { AreaFrame } from '../engine/areas';
import { applyHomography, geometryFromSource, geometryToSource, guideKind, storedPerspective, tiltOf, type Point } from '../engine/perspective';
import { effectiveFraming } from '../engine/recipe-to-adjustments';
import { applyChanges } from './edit-controls';
import { FOCAL_PATH, HORIZONTAL_PATH, VERTICAL_PATH } from './perspective-controls';
import { framedSizeOf, isFrameOf, solveDrawnGuides, type DrawnGuide } from './perspective-guides';
import { docToStage, stageToDoc, type StageBox } from './stage-point';
import { recipeOf } from '@lopsy/photos-core/test-support/recipe';

import { loadEngineForTests } from '../engine/engine-for-tests';

// The frame geometry is the engine's (lopsy_core::frame_geometry): its module, loaded before the cases are built.
await loadEngineForTests();

function map(m: Parameters<typeof applyHomography>[0], p: Point): Point {
  const q = applyHomography(m, p.x, p.y);
  if (!q) throw new Error('behind the horizon');
  return { x: q[0], y: q[1] };
}

interface Geometry {
  readonly rotate: QuarterTurns;
  readonly flipH: boolean;
  /** The oriented source, before Rotate. */
  readonly source: { width: number; height: number };
  readonly angle: number;
  /** Stored, as the recipe has it. */
  readonly perspective: { vertical: number; horizontal: number; focal: number };
  readonly crop: Point;
}

function recipeFor(g: Geometry): Recipe {
  return recipeOf({ framing: { rotate: g.rotate, flipH: g.flipH, angle: g.angle, perspective: g.perspective } });
}

function frameOf(g: Geometry): AreaFrame {
  return { framing: { rotate: g.rotate, flipH: g.flipH }, angle: g.angle, sourceWidth: g.source.width, sourceHeight: g.source.height, cropX: g.crop.x, cropY: g.crop.y };
}

/**
 * Lines that are upright (x fixed) and level (y fixed) on the picture the
 * target correction makes, taken back to the framed photo (F) and then
 * forward to where the picture shown now has them on the stage.
 */
function drawnOnStage(now: Geometry, target: { seen: { vertical: number; horizontal: number }; focal: number; angle: number }, box: StageBox, doc: { width: number; height: number }) {
  const frame = frameOf(now);
  const framed = framedSizeOf(frame);
  const toF = geometryToSource(tiltOf({ ...target.seen, focal: target.focal }, { rotate: 0, flipH: false }), target.angle, framed);
  const fromF = geometryFromSource(tiltOf(now.perspective, frame.framing), now.angle, framed);
  const w = framed.width;
  const h = framed.height;
  const toStage = (x: number, y: number) => {
    const t = map(fromF, map(toF, { x, y }));
    return docToStage({ x: t.x - now.crop.x, y: t.y - now.crop.y }, { box, doc });
  };
  const line = (ax: number, ay: number, bx: number, by: number) => ({ a: toStage(ax, ay), b: toStage(bx, by) });
  return {
    verticals: [line(0.25 * w, 0.2 * h, 0.25 * w, 0.8 * h), line(0.75 * w, 0.75 * h, 0.75 * w, 0.25 * h)],
    horizontals: [line(0.15 * w, 0.25 * h, 0.85 * w, 0.25 * h), line(0.8 * w, 0.8 * h, 0.2 * w, 0.8 * h)],
  };
}

/** The guides tool's own steps for a stage line: into document pixels, classed by how it lies. */
function guide(line: { a: Point; b: Point }, box: StageBox, doc: { width: number; height: number }): DrawnGuide {
  const a = stageToDoc(line.a, { box, doc });
  const b = stageToDoc(line.b, { box, doc });
  return { a, b, kind: guideKind(a, b) };
}

const NOW: Geometry = {
  rotate: 90,
  flipH: true,
  source: { width: 400, height: 600 },
  angle: -2,
  perspective: { vertical: 0, horizontal: 6, focal: 28 },
  crop: { x: 12, y: 8 },
};
const DOC = { width: 560, height: 370 };
const BOX: StageBox = { left: 40, top: 30, width: 560 * 0.75, height: 370 * 0.75 };
const TARGET = { seen: { vertical: 12.3, horizontal: -7.5 }, focal: 35, angle: 3.25 };

describe('stage and document', () => {
  it('maps a stage point into document pixels and back', () => {
    const p = { x: 123.5, y: 77.25 };
    const back = docToStage(stageToDoc(p, { box: BOX, doc: DOC }), { box: BOX, doc: DOC });
    expect(back.x).toBeCloseTo(p.x, 9);
    expect(back.y).toBeCloseTo(p.y, 9);
    expect(stageToDoc({ x: BOX.left, y: BOX.top }, { box: BOX, doc: DOC })).toEqual({ x: 0, y: 0 });
  });

  it('swaps the framed size for a quarter turn', () => {
    expect(framedSizeOf(frameOf(NOW))).toEqual({ width: 600, height: 400 });
    expect(framedSizeOf(frameOf({ ...NOW, rotate: 180 }))).toEqual({ width: 400, height: 600 });
  });
});

describe('isFrameOf', () => {
  it('is the recipe’s frame only with its Rotate, Flip and Straighten applied', () => {
    const recipe = recipeFor(NOW);
    const frame = { ...frameOf(NOW), framing: effectiveFraming(recipe.framing) };
    expect(isFrameOf(frame, recipe)).toBe(true);
    expect(isFrameOf({ ...frame, angle: 0 }, recipe)).toBe(false);
    expect(isFrameOf({ ...frame, framing: { rotate: 0, flipH: true } }, recipe)).toBe(false);
    expect(isFrameOf({ ...frame, framing: { rotate: 90, flipH: false } }, recipe)).toBe(false);
  });
});

describe('solveDrawnGuides', () => {
  it('takes lines from the stage to the framed photo through the geometry shown, and gets the chosen correction back', () => {
    const recipe = recipeFor(NOW);
    const { verticals, horizontals } = drawnOnStage(NOW, TARGET, BOX, DOC);
    const guides = [...verticals, ...horizontals].map((l) => guide(l, BOX, DOC));
    expect(guides.map((g) => g.kind)).toEqual(['vertical', 'vertical', 'horizontal', 'horizontal']);
    const outcome = solveDrawnGuides(guides, frameOf(NOW), recipe);
    if (outcome.kind !== 'solved') throw new Error(outcome.message);
    expect(outcome.solution.vertical).toBeCloseTo(TARGET.seen.vertical, 6);
    expect(outcome.solution.horizontal).toBeCloseTo(TARGET.seen.horizontal, 6);
    expect(outcome.solution.focal).toBe(TARGET.focal);
    expect(outcome.solution.angle).toBeCloseTo(TARGET.angle, 6);
    // Stored on the unrotated photo: the framing's swap and signs undone.
    const stored = storedPerspective(TARGET.seen, effectiveFraming(recipe.framing));
    expect(outcome.changes[VERTICAL_PATH]).toBeCloseTo(stored.vertical, 6);
    expect(outcome.changes[HORIZONTAL_PATH]).toBeCloseTo(stored.horizontal, 6);
    expect(outcome.changes[FOCAL_PATH]).toBe(35);
    expect(outcome.changes['framing.angle']).toBeCloseTo(3.25, 6);
    expect(outcome.message).toBe('Perspective set from the guides: Vertical +12.3, Horizontal −7.5, Focal length 35 mm, Angle +3.3.');
  });

  it('makes upright lines upright, whatever geometry they were drawn on', () => {
    for (const now of [
      { ...NOW, rotate: 0 as QuarterTurns, flipH: false, angle: 0, perspective: { vertical: 0, horizontal: 0, focal: 28 }, crop: { x: 0, y: 0 } },
      { ...NOW, rotate: 270 as QuarterTurns, flipH: false, angle: 5, perspective: { vertical: -10, horizontal: 4, focal: 50 } },
      { ...NOW, rotate: 180 as QuarterTurns, flipH: true },
    ]) {
      const { verticals } = drawnOnStage(now, TARGET, BOX, DOC);
      const guides = verticals.map((l) => guide(l, BOX, DOC));
      const frame = frameOf(now);
      const recipe = recipeFor(now);
      const outcome = solveDrawnGuides(guides, frame, recipe);
      if (outcome.kind !== 'solved') throw new Error(outcome.message);
      // One pair: the focal length is kept.
      expect(outcome.solution.focal).toBe(now.perspective.focal);
      // The lines as drawn, on F, then through the solved geometry: upright to within the values' rounding.
      const tiltNow = tiltOf(now.perspective, frame.framing);
      const toF = geometryToSource(tiltNow, now.angle, framedSizeOf(frame));
      const solved = applyChanges(recipe, outcome.changes);
      const fromF = geometryFromSource(tiltOf(solved.framing.perspective, frame.framing), solved.framing.angle, framedSizeOf(frame));
      for (const g of guides) {
        const a = map(fromF, map(toF, { x: g.a.x + now.crop.x, y: g.a.y + now.crop.y }));
        const b = map(fromF, map(toF, { x: g.b.x + now.crop.x, y: g.b.y + now.crop.y }));
        const off = Math.atan(Math.abs(b.x - a.x) / Math.abs(b.y - a.y)) * (180 / Math.PI);
        expect(off, JSON.stringify(now)).toBeLessThan(0.05);
      }
    }
  });

  it('leaves a kind with one line out', () => {
    const recipe = recipeFor(NOW);
    const { verticals, horizontals } = drawnOnStage(NOW, TARGET, BOX, DOC);
    const [level] = horizontals;
    if (!level) throw new Error('no level line');
    const withOne = [...verticals, level].map((l) => guide(l, BOX, DOC));
    const pairOnly = verticals.map((l) => guide(l, BOX, DOC));
    expect(solveDrawnGuides(withOne, frameOf(NOW), recipe)).toEqual(solveDrawnGuides(pairOnly, frameOf(NOW), recipe));
  });

  it('changes only what differs from the recipe', () => {
    const plain: Geometry = { ...NOW, rotate: 0, flipH: false, angle: 0, perspective: { vertical: 0, horizontal: 0, focal: 28 }, crop: { x: 0, y: 0 } };
    const upright: DrawnGuide[] = [
      { a: { x: 100, y: 50 }, b: { x: 100, y: 300 }, kind: 'vertical' },
      { a: { x: 400, y: 40 }, b: { x: 400, y: 320 }, kind: 'vertical' },
    ];
    const outcome = solveDrawnGuides(upright, frameOf(plain), recipeFor(plain));
    expect(outcome.kind).toBe('solved');
    if (outcome.kind === 'solved') expect(outcome.changes).toEqual({});
  });

  it('says why two lines along one line give nothing', () => {
    const plain: Geometry = { ...NOW, rotate: 0, flipH: false, angle: 0, perspective: { vertical: 0, horizontal: 0, focal: 28 }, crop: { x: 0, y: 0 } };
    const outcome = solveDrawnGuides(
      [
        { a: { x: 200, y: 50 }, b: { x: 200, y: 150 }, kind: 'vertical' },
        { a: { x: 200, y: 200 }, b: { x: 200, y: 350 }, kind: 'vertical' },
      ],
      frameOf(plain),
      recipeFor(plain),
    );
    expect(outcome).toEqual({ kind: 'refused', message: 'Those lines do not give a correction: the two upright lines lie along one line.' });
  });

  it('says why lines that cross in the picture give nothing', () => {
    const plain: Geometry = { ...NOW, rotate: 0, flipH: false, angle: 0, perspective: { vertical: 0, horizontal: 0, focal: 28 }, crop: { x: 0, y: 0 } };
    const outcome = solveDrawnGuides(
      [
        { a: { x: 150, y: 0 }, b: { x: 250, y: 400 }, kind: 'vertical' },
        { a: { x: 250, y: 0 }, b: { x: 150, y: 400 }, kind: 'vertical' },
      ],
      frameOf(plain),
      recipeFor(plain),
    );
    expect(outcome).toEqual({ kind: 'refused', message: 'Those lines do not give a correction: the two upright lines lean together too steeply to be squared up.' });
  });

  it('says when no kind has two lines', () => {
    const outcome = solveDrawnGuides([{ a: { x: 1, y: 1 }, b: { x: 1, y: 100 }, kind: 'vertical' }], frameOf(NOW), recipeFor(NOW));
    expect(outcome.kind).toBe('refused');
  });

  it('says when a value stopped at its slider’s end', () => {
    const plain: Geometry = { ...NOW, rotate: 0, flipH: false, angle: 0, perspective: { vertical: 0, horizontal: 0, focal: 28 }, crop: { x: 0, y: 0 } };
    const outcome = solveDrawnGuides(
      [
        { a: { x: 100, y: 400 }, b: { x: 180, y: 0 }, kind: 'vertical' },
        { a: { x: 500, y: 400 }, b: { x: 420, y: 0 }, kind: 'vertical' },
      ],
      frameOf(plain),
      recipeFor(plain),
    );
    if (outcome.kind !== 'solved') throw new Error(outcome.message);
    expect(outcome.solution.isClamped).toBe(true);
    expect(outcome.message).toContain('The lines asked for more than the sliders give');
  });
});
