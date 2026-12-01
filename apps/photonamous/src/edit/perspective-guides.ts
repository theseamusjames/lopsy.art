/**
 * Perspective guides between the stage and the maths (pure): lines drawn
 * over the photo, kept in document pixels, taken to the framed photo
 * before perspective (F, engine/perspective.ts) with the geometry the
 * picture on screen was made with, and solved into the recipe changes
 * Apply makes.
 *
 * Stage → document is the view's scale and offset (as the mask handles and
 * the white-balance picker have it); document → T, the turned picture in
 * the frame's box, adds the crop's origin; T → F is `geometryToSource`
 * with Straighten's applied angle and the perspective in use.
 */

import type { Recipe } from '@lopsy/photos-core/library/recipe';
import type { Json } from '@lopsy/photos-core/library/types';
import type { AreaFrame } from '../engine/areas';
import {
  applyHomography,
  geometryToSource,
  solveGuides,
  storedPerspective,
  tiltOf,
  type GuideKind,
  type GuideLine,
  type GuideSolution,
  type Perspective,
  type Point,
  type Tilt,
} from '../engine/perspective';
import { effectiveFraming, framingAngle } from '../engine/recipe-to-adjustments';
import { changeLabel } from './edit-controls';
import { FOCAL_PATH, HORIZONTAL_PATH, VERTICAL_PATH, seenPair } from './perspective-controls';

/** A line drawn with the guides tool, in document pixels, and how it lay on screen. */
export interface DrawnGuide {
  readonly a: Point;
  readonly b: Point;
  readonly kind: GuideKind;
}

/** A rectangle on the stage, CSS pixels from its top-left. */
export interface StageBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** The history step Apply makes. */
export const GUIDES_LABEL = 'Perspective guides';

/** A stage point in document pixels, the document shown in `box`. */
export function stageToDoc(p: Point, box: StageBox, doc: Size): Point {
  return { x: ((p.x - box.left) / box.width) * doc.width, y: ((p.y - box.top) / box.height) * doc.height };
}

/** A document pixel on the stage: the inverse of `stageToDoc`. */
export function docToStage(p: Point, box: StageBox, doc: Size): Point {
  return { x: box.left + (p.x / doc.width) * box.width, y: box.top + (p.y / doc.height) * box.height };
}

/** The framed photo's size: the oriented source turned by Rotate. */
export function framedSizeOf(frame: AreaFrame): Size {
  const isQuarter = frame.framing.rotate === 90 || frame.framing.rotate === 270;
  return isQuarter ? { width: frame.sourceHeight, height: frame.sourceWidth } : { width: frame.sourceWidth, height: frame.sourceHeight };
}

/**
 * Whether the engine's frame is the one `recipe` asks for: its Rotate,
 * Flip and Straighten applied. A frame behind the recipe (the layer waits
 * for the next render) would put the lines in the wrong place.
 */
export function isFrameOf(frame: AreaFrame, recipe: Recipe): boolean {
  const framing = effectiveFraming(recipe.framing);
  return frame.framing.rotate === framing.rotate && frame.framing.flipH === framing.flipH && frame.angle === framingAngle(recipe.framing);
}

/** A document pixel on the framed photo before perspective (F); null where the geometry sends it nowhere. */
export function docToFramed(p: Point, frame: AreaFrame, tilt: Tilt | null): Point | null {
  const m = geometryToSource(tilt, frame.angle, framedSizeOf(frame));
  const q = applyHomography(m, p.x + frame.cropX, p.y + frame.cropY);
  return q ? { x: q[0], y: q[1] } : null;
}

/** The pairs to solve from, on F: a kind with two lines; a kind with one is left out. Null when a point cannot be mapped. */
export function guidesInFramed(guides: readonly DrawnGuide[], frame: AreaFrame, tilt: Tilt | null): { verticals: GuideLine[]; horizontals: GuideLine[] } | null {
  const of = (kind: GuideKind): GuideLine[] | null => {
    const drawn = guides.filter((g) => g.kind === kind);
    if (drawn.length !== 2) return [];
    const lines: GuideLine[] = [];
    for (const g of drawn) {
      const a = docToFramed(g.a, frame, tilt);
      const b = docToFramed(g.b, frame, tilt);
      if (!a || !b) return null;
      lines.push({ a, b });
    }
    return lines;
  };
  const verticals = of('vertical');
  const horizontals = of('horizontal');
  return verticals && horizontals ? { verticals, horizontals } : null;
}

export type GuidesOutcome =
  | {
      readonly kind: 'solved';
      readonly solution: GuideSolution;
      /** The recipe values that change: the stored Vertical and Horizontal, the focal length and the angle. */
      readonly changes: Record<string, Json>;
      /** What Apply says. */
      readonly message: string;
    }
  | { readonly kind: 'refused'; readonly message: string };

const KIND_WORD: Readonly<Record<GuideKind, string>> = { vertical: 'upright', horizontal: 'level' };

/** Whether two lines lie along one line, to within a little of the frame's diagonal. */
function isOneLine(l1: GuideLine, l2: GuideLine, framed: Size): boolean {
  const dx = l1.b.x - l1.a.x;
  const dy = l1.b.y - l1.a.y;
  const len = Math.hypot(dx, dy);
  if (!(len > 0)) return true;
  const off = (p: Point) => Math.abs((p.x - l1.a.x) * dy - (p.y - l1.a.y) * dx) / len;
  const slack = 0.002 * Math.hypot(framed.width, framed.height);
  return off(l2.a) <= slack && off(l2.b) <= slack;
}

/** Why the lines give no correction, said after "Those lines do not give a correction: ". */
function refusalReason(verticals: readonly GuideLine[], horizontals: readonly GuideLine[], framed: Size, current: Perspective): string {
  const pairs: [GuideKind, readonly GuideLine[]][] = [
    ['vertical', verticals],
    ['horizontal', horizontals],
  ];
  for (const [kind, pair] of pairs) {
    const [l1, l2] = pair;
    if (l1 && l2 && isOneLine(l1, l2, framed)) return `the two ${KIND_WORD[kind]} lines lie along one line`;
  }
  for (const [kind, pair] of pairs) {
    if (pair.length !== 2) continue;
    const alone = solveGuides({ verticals: kind === 'vertical' ? pair : [], horizontals: kind === 'horizontal' ? pair : [], framed, current });
    if (!alone) return `the two ${KIND_WORD[kind]} lines lean together too steeply to be squared up`;
  }
  return 'the upright and level lines do not agree on one correction';
}

/** "Those lines do not give a correction: …". */
export function refusalText(reason: string): string {
  return `Those lines do not give a correction: ${reason}.`;
}

/** The sentence for a solution: every value it sets, and whether a value stopped at its slider's end. */
export function solutionText(solution: GuideSolution): string {
  const values = [
    changeLabel('Vertical', VERTICAL_PATH, solution.vertical),
    changeLabel('Horizontal', HORIZONTAL_PATH, solution.horizontal),
    `Focal length ${solution.focal} mm`,
    changeLabel('Angle', 'framing.angle', solution.angle),
  ];
  const clamped = solution.isClamped ? ' The lines asked for more than the sliders give, so the correction stops at their limit.' : '';
  return `Perspective set from the guides: ${values.join(', ')}.${clamped}`;
}

/**
 * The recipe values a solution changes (seen values turned back to the
 * stored ones by the framing): the stored Vertical and Horizontal, the
 * focal length and the angle, each only where it differs from now. Guides'
 * Apply and Auto (perspective-auto.ts) both make their step with it.
 */
export function solutionChanges(solution: GuideSolution, recipe: Recipe): Record<string, Json> {
  const stored = recipe.framing.perspective;
  const next = storedPerspective({ vertical: solution.vertical, horizontal: solution.horizontal }, effectiveFraming(recipe.framing));
  const wanted: Record<string, number> = {
    [VERTICAL_PATH]: next.vertical,
    [HORIZONTAL_PATH]: next.horizontal,
    [FOCAL_PATH]: solution.focal,
    'framing.angle': solution.angle,
  };
  const now: Record<string, number> = {
    [VERTICAL_PATH]: stored.vertical,
    [HORIZONTAL_PATH]: stored.horizontal,
    [FOCAL_PATH]: stored.focal,
    'framing.angle': framingAngle(recipe.framing),
  };
  const changes: Record<string, Json> = {};
  for (const [path, value] of Object.entries(wanted)) if (value !== now[path]) changes[path] = value;
  return changes;
}

/**
 * The correction the drawn lines ask for, with the geometry of the picture
 * they were drawn on: `frame` (the engine's, which must be `recipe`'s,
 * `isFrameOf`) and the recipe's perspective.
 */
export function solveDrawnGuides(guides: readonly DrawnGuide[], frame: AreaFrame, recipe: Recipe): GuidesOutcome {
  const framing = effectiveFraming(recipe.framing);
  const stored = recipe.framing.perspective;
  const tilt = tiltOf(stored, framing);
  const framed = framedSizeOf(frame);
  const lines = guidesInFramed(guides, frame, tilt);
  if (!lines) return { kind: 'refused', message: refusalText('a line lies outside what the picture can show') };
  const { verticals, horizontals } = lines;
  if (verticals.length === 0 && horizontals.length === 0) return { kind: 'refused', message: 'Draw two lines of one kind first: two upright or two level.' };
  const current: Perspective = { ...seenPair(recipe), focal: stored.focal };
  const solution = solveGuides({ verticals, horizontals, framed, current });
  if (!solution) return { kind: 'refused', message: refusalText(refusalReason(verticals, horizontals, framed, current)) };

  const changes = solutionChanges(solution, recipe);
  return { kind: 'solved', solution, changes, message: solutionText(solution) };
}
