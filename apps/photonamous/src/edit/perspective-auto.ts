import type { RecipeValues } from '@lopsy/photos-core/library/recipe';
/**
 * Perspective's Auto between the engine's detection and the recipe (pure):
 * the three choices of its menu, the correction for one (engine/
 * perspective-auto.ts `solveAuto`, with the photo's framing, perspective
 * and angle as the recipe has them), the recipe changes it makes as one
 * history step, and what it says.
 */

import type { Recipe } from '@lopsy/photos-core/library/recipe';
import type { AreaFrame } from '../engine/areas';
import { solveAuto, type AutoFamily, type AutoMode, type AutoResult, type Detection } from '../engine/perspective-auto';
import { framingAngle } from '../engine/recipe-to-adjustments';
import { changeLabel } from './edit-controls';
import { HORIZONTAL_PATH, VERTICAL_PATH, seenPair } from './perspective-controls';
import { framedSizeOf, solutionChanges } from './perspective-guides';

/** The history step Auto makes. */
export const AUTO_LABEL = 'Perspective: auto';

export interface AutoChoice {
  readonly mode: AutoMode;
  readonly title: string;
  readonly detail: string;
}

/** The Auto menu's items, in order. */
export const AUTO_CHOICES: readonly AutoChoice[] = [
  { mode: 'upright', title: 'Upright', detail: 'Uprights made vertical and parallel' },
  { mode: 'level', title: 'Level', detail: 'Level lines made horizontal and parallel' },
  { mode: 'both', title: 'Upright and level', detail: 'Both, from the lines the photo shows clearly' },
];

export type AutoOutcome =
  | { readonly kind: 'solved'; readonly changes: RecipeValues; readonly message: string }
  | { readonly kind: 'unchanged'; readonly message: string }
  | { readonly kind: 'refused'; readonly message: string };

const WORD: Readonly<Record<AutoFamily, string>> = { vertical: 'upright', horizontal: 'level' };

const MODE_WORDS: Readonly<Record<AutoMode, string>> = { upright: 'upright', level: 'level', both: 'upright or level' };

const WHY: Readonly<Record<'none' | 'few' | 'imprecise' | 'steep', string>> = {
  none: '',
  few: '',
  imprecise: ': the lines in the photo do not agree closely enough to correct by',
  steep: ': the lines found lean too far to be the photo’s own',
};

/** What Auto says when it changes nothing because it found nothing clear. */
function refusalMessage(result: Extract<AutoResult, { kind: 'refused' }>, mode: AutoMode): string {
  if (result.isUnsolvable) return 'The lines found ask for more correction than the photo can take, so nothing was changed.';
  const reasons = new Set(result.unclear.map((u) => u.why));
  const [only] = [...reasons];
  const why = reasons.size === 1 && only ? WHY[only] : '';
  return `No clear ${MODE_WORDS[mode]} lines found${why}.`;
}

function unchangedMessage(used: readonly AutoFamily[]): string {
  if (used.length === 2) return 'The upright and level lines are already straight, so nothing was changed.';
  return used[0] === 'horizontal' ? 'The level lines are already level, so nothing was changed.' : 'The uprights are already upright, so nothing was changed.';
}

function solvedMessage(result: Extract<AutoResult, { kind: 'solved' }>): string {
  const { solution } = result;
  const values = [
    changeLabel('Vertical', VERTICAL_PATH, solution.vertical),
    changeLabel('Horizontal', HORIZONTAL_PATH, solution.horizontal),
    changeLabel('Angle', 'framing.angle', solution.angle),
  ];
  const notes: string[] = [];
  if (result.share < 1) notes.push('The lines leaned only slightly, so they are corrected in part.');
  for (const family of result.skipped) notes.push(`No clear ${WORD[family]} lines were found, so they are left as they were.`);
  if (solution.isClamped) notes.push('The lines asked for more than the sliders give, so the correction stops at their limit.');
  return [`Perspective set automatically: ${values.join(', ')}.`, ...notes].join(' ');
}

/**
 * What Auto does to `recipe` for `mode`, from the lines detected on the
 * picture `frame` describes (the engine's, which must be `recipe`'s).
 */
export function solveAutoPerspective(detection: Detection, frame: AreaFrame, recipe: Recipe, mode: AutoMode): AutoOutcome {
  const result = solveAuto({
    detection,
    mode,
    framed: framedSizeOf(frame),
    current: { ...seenPair(recipe), focal: recipe.framing.perspective.focal },
    angle: framingAngle(recipe.framing),
  });
  if (result.kind === 'refused') return { kind: 'refused', message: refusalMessage(result, mode) };
  if (result.kind === 'unchanged') return { kind: 'unchanged', message: unchangedMessage(result.used) };
  const changes = solutionChanges(result.solution, recipe);
  if (Object.keys(changes).length === 0) return { kind: 'unchanged', message: unchangedMessage(result.used) };
  return { kind: 'solved', changes, message: solvedMessage(result) };
}
