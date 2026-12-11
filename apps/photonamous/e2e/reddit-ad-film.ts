/**
 * What one Reddit ad film is: the playground photo, the session of steps
 * the recorder (reddit-ad.record.ts) performs on it, and the recipe it must
 * end on. One module per film (reddit-ad-oranges.ts, reddit-ad-cocktail.ts);
 * `REDDIT_AD_FILM` chooses one, the oranges by default.
 */
import { cocktail } from './reddit-ad-cocktail';
import { oranges } from './reddit-ad-oranges';
import type { Point } from './screen-recording';

/** A crop, normalized to the photo as framed. */
export interface Crop {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The right-hand rail's buttons the sessions use. */
export type Group = 'Starred' | 'Light' | 'Color' | 'Detail' | 'Finish';

/**
 * A step of the session. Values are the controls' own (what the recipe
 * stores). `via` are the values a drag passes through before it settles,
 * so a control is seen to overshoot and come back in one movement.
 * `loose`: a try the session takes back later, so where the drag lands is
 * kept as it is, not finished with the keyboard.
 */
export type Step =
  | { readonly kind: 'crop' }
  | { readonly kind: 'group'; readonly group: Group }
  | { readonly kind: 'open' | 'fold'; readonly tool: string }
  | { readonly kind: 'slide'; readonly tool: string; readonly label: string; readonly to: number; readonly via?: readonly number[] }
  | { readonly kind: 'tab'; readonly tool: string; readonly tab: string }
  | { readonly kind: 'pick'; readonly tool: string; readonly label: string; readonly hue: number; readonly saturation: number; readonly via?: Point; readonly loose?: boolean }
  /** A point added to a curve (`label`, the editor's name: "Red curve") by a press on the line at `at`, dragged to `to`; both in the curve's unit box. */
  | { readonly kind: 'curve'; readonly tool: string; readonly label: string; readonly at: Point; readonly to: Point }
  /** The curve's point at `at` taken away with a double-click. */
  | { readonly kind: 'uncurve'; readonly tool: string; readonly label: string; readonly at: Point }
  /** The pointer back to where it started; with the split ending, to the Split button, where the ending begins. */
  | { readonly kind: 'rest' };

/**
 * How a film ends, after the edit. `hold`: a second on the finished edit.
 * `split`: before and after, at the app's own pace, not sped up: the split
 * view opened with its divider at the photo's left edge (where all of the
 * photo is the edit, so opening it changes nothing in the picture), the
 * divider dragged across and back, a second's hold at half and half, then
 * the split closed and a second's hold on the finished edit.
 */
export type Ending = 'hold' | 'split';

export interface Film {
  /** Its name: the MP4 is `<name>-edit-4x3.mp4`. */
  readonly name: string;
  /** The playground's id for the photo (its manifest); `?photo=` opens it first. */
  readonly photo: string;
  readonly fileName: string;
  /** The tools starred in the Edit view's storage before the page loads, in order: the film ends in Starred. */
  readonly stars: readonly string[];
  /** The crop the session drags: the corner in at the photo's own shape, then the crop moved by (x, y). */
  readonly crop: Crop;
  /** The edit's length in the film before the ending, in seconds, unless REDDIT_AD_SECONDS says otherwise. */
  readonly seconds: number;
  /** Its ending, unless REDDIT_AD_ENDING says otherwise; another ending's files get its name (`-split`). */
  readonly ending: Ending;
  readonly steps: readonly Step[];
  /** What the recipe must hold at the end, as paths (`recipe.` dropped). */
  readonly expected: Readonly<Record<string, unknown>>;
}

const FILMS: Readonly<Record<string, Film>> = { oranges, cocktail };

/** The film `REDDIT_AD_FILM` names, the oranges by default. */
export function chosenFilm(name = process.env.REDDIT_AD_FILM || 'oranges'): Film {
  const film = FILMS[name];
  if (!film) throw new Error(`REDDIT_AD_FILM must be one of ${Object.keys(FILMS).join(', ')}, not ${name}`);
  return film;
}
