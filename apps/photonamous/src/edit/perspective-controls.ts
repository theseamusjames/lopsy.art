import type { RecipeValues } from '@lopsy/photos-core/library/recipe';
/**
 * The Edit panel's Perspective section, between the recipe and its
 * sliders (pure). The recipe stores Vertical and Horizontal on the
 * unrotated photo, as it stores the crop, so a Rotate or Flip turns the
 * picture with its correction. The sliders show and set them as seen on
 * the framed picture: after a quarter turn the stored Vertical is what the
 * picture shows as Horizontal, and after a Flip the Horizontal changes
 * sign (engine/perspective.ts `seenPerspective`, `storedPerspective`). One
 * seen slider is always exactly one stored value, maybe negated, so a
 * change writes that one path and nothing else.
 *
 * The section's controls are keyed by the stored paths (they name the
 * ranges and the defaults); a slider's value and its change go through
 * `perspectiveValues` and `perspectiveSliderChanges`.
 */

import type { Recipe } from '@lopsy/photos-core/library/recipe';
import { isPerspectiveIdentity, seenPerspective, storedPerspective, type PerspectivePair } from '../engine/perspective';
import { effectiveFraming, type Framing } from '../engine/recipe-to-adjustments';
import { changeLabel, rangeOf, type ControlDef, type GroupDef } from './edit-controls';
import type { SliderReadout } from './EditSlider/EditSlider';
import { parseValue } from './EditSlider/readout';

export const VERTICAL_PATH = 'framing.perspective.vertical';
export const HORIZONTAL_PATH = 'framing.perspective.horizontal';
export const FOCAL_PATH = 'framing.perspective.focal';

/** Perspective: framing, as Straighten is, so it has no eye and is no mask's; Copy edits and presets carry it with Framing. */
export const PERSPECTIVE_GROUP: GroupDef = {
  id: 'perspective',
  title: 'Perspective',
  controls: [
    { path: VERTICAL_PATH, label: 'Vertical' },
    { path: HORIZONTAL_PATH, label: 'Horizontal' },
    { path: FOCAL_PATH, label: 'Focal length', isPosition: true },
  ],
};

type Axis = 'vertical' | 'horizontal';

function axisOf(path: string): Axis | null {
  if (path === VERTICAL_PATH) return 'vertical';
  if (path === HORIZONTAL_PATH) return 'horizontal';
  return null;
}

/** Vertical and Horizontal as the framed picture shows them. */
export function seenPair(recipe: Recipe): PerspectivePair {
  return seenPerspective(recipe.framing.perspective, effectiveFraming(recipe.framing));
}

/** What the section's sliders show, by control path: the seen values, and the focal length as stored. */
export function perspectiveValues(recipe: Recipe): Record<string, number> {
  const seen = seenPair(recipe);
  return { [VERTICAL_PATH]: seen.vertical, [HORIZONTAL_PATH]: seen.horizontal, [FOCAL_PATH]: recipe.framing.perspective.focal };
}

/** The stored path a seen slider is under `framing`, and whether it is negated there. */
export function storedAxis(axis: Axis, framing: Framing): { readonly path: string; readonly sign: 1 | -1 } {
  const unit = storedPerspective(axis === 'vertical' ? { vertical: 1, horizontal: 0 } : { vertical: 0, horizontal: 1 }, framing);
  if (unit.vertical !== 0) return { path: VERTICAL_PATH, sign: unit.vertical > 0 ? 1 : -1 };
  return { path: HORIZONTAL_PATH, sign: unit.horizontal > 0 ? 1 : -1 };
}

/** The recipe change a slider of the section makes: one stored path, the seen value turned back by the framing. */
export function perspectiveSliderChanges(framing: Framing, path: string, value: number): RecipeValues {
  const axis = axisOf(path);
  if (!axis) return { [path]: value };
  const { path: stored, sign } = storedAxis(axis, framing);
  const v = sign * value;
  return { [stored]: v === 0 ? 0 : v };
}

/** 'Vertical +12.0', 'Horizontal −3.5', 'Focal length 35 mm'. */
export function perspectiveChangeLabel(control: ControlDef, value: number): string {
  if (control.path === FOCAL_PATH) return `Focal length ${Math.round(value)} mm`;
  return changeLabel(control.label, control.path, value);
}

/** The focal length reads in millimetres: '28 mm'; '35', '35 mm' and '35mm' are all read. */
export const FOCAL_READOUT: SliderReadout = {
  format: (value) => `${Math.round(value)} mm`,
  parse: (text) => parseValue(text.replace(/\s*mm\s*$/i, ''), rangeOf(FOCAL_PATH)),
};

export const PERSPECTIVE_DISPLAYS: Readonly<Record<string, SliderReadout>> = { [FOCAL_PATH]: FOCAL_READOUT };

/** Why the focal length is disabled while Vertical and Horizontal are both 0: it then changes nothing. */
export const FOCAL_UNUSED_NOTE = 'Focal length is used once Vertical or Horizontal is set.';

/** The section's controls that are disabled on their own, by path, with why. */
export function perspectiveNotes(recipe: Recipe): Record<string, string> {
  return isPerspectiveIdentity(recipe.framing.perspective) ? { [FOCAL_PATH]: FOCAL_UNUSED_NOTE } : {};
}
