/**
 * What one Reddit ad film is: the playground photo, the session of steps
 * the recorder (reddit-ad.record.ts) performs on it, and the recipe it must
 * end on. One module per film (reddit-ad-oranges.ts, reddit-ad-cocktail.ts,
 * reddit-ad-statue.ts); `REDDIT_AD_FILM` chooses one, the oranges by default.
 */
import { cocktail } from './reddit-ad-cocktail';
import { oranges } from './reddit-ad-oranges';
import { statue } from './reddit-ad-statue';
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
 * kept as it is, not finished with the keyboard. `entry`: the History
 * step it replays (a film that replays a History step for step), for the
 * timeline; `part`, when the step is one of several that make that entry
 * ("Punchy 1 of 8": a preset set slider by slider).
 */
export type Step =
  | { readonly kind: 'crop'; readonly entry?: number }
  | { readonly kind: 'group'; readonly group: Group }
  | { readonly kind: 'open' | 'fold'; readonly tool: string }
  | { readonly kind: 'slide'; readonly tool: string; readonly label: string; readonly to: number; readonly via?: readonly number[]; readonly entry?: number; readonly part?: string }
  | { readonly kind: 'tab'; readonly tool: string; readonly tab: string }
  | { readonly kind: 'pick'; readonly tool: string; readonly label: string; readonly hue: number; readonly saturation: number; readonly via?: Point; readonly loose?: boolean }
  /**
   * A point added to a curve or moved on it, as one History step: pressed at `at` (a point's place grabs
   * it; elsewhere a new point is made there) and dragged to `to`, which is where it stays, exactly. Both in
   * the curve's unit box; `label` is the editor's name ("Red curve"). With `onLine`, `at.y` is not used:
   * the press is on the curve's line at `at.x` (or, where that would grab a point, between its neighbours).
   */
  | { readonly kind: 'curve'; readonly tool: string; readonly label: string; readonly at: Point; readonly to: Point; readonly onLine?: boolean; readonly entry?: number }
  /** The curve's point at `at` taken away with a double-click. */
  | { readonly kind: 'uncurve'; readonly tool: string; readonly label: string; readonly at: Point; readonly entry?: number }
  /** The left column (Presets, Versions, History) opened at Presets with its icon, or folded with its button. */
  | { readonly kind: 'presets'; readonly open: boolean }
  /** A preset clicked in the left column's Presets (open), the pointer kept off the other presets, which preview on hover. */
  | { readonly kind: 'preset'; readonly name: string; readonly entry?: number }
  /** The Color group's Profile menu set to the profile named `name` (its option's text). */
  | { readonly kind: 'profile'; readonly name: string; readonly entry?: number }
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
  /**
   * What the Edit column remembers on the device, as the localStorage items the app reads
   * (`photonamous.edit-tools-open`, `photonamous.edit-group`, …), when the film has the column as someone
   * had it; otherwise `stars` with every tool folded and Starred shown.
   */
  readonly editColumn?: Readonly<Record<string, string>>;
  /** The History the session must leave, entry for entry; read back and compared (`HistoryEntry`). */
  readonly history?: readonly HistoryEntry[];
  /**
   * The split ending begins by folding the Edit column, so the photo takes most of the frame for the before
   * and after (default false); REDDIT_AD_FOLD_COLUMN=1 or 0 says otherwise for a take.
   */
  readonly foldColumn?: boolean;
  /** Added to the names of the film's files after `-4x3` (`-presets`), for another way of recording the same edit. */
  readonly variant?: string;
  /** Where the pointer rests at the start and the end, from the frame's bottom right corner; default the right column's foot. */
  readonly rest?: { readonly fromRight: number; readonly fromBottom: number };
  /** The curve and crop drags' times as a share of the recorder's own (default 1): below 1, quicker. */
  readonly pace?: { readonly curve?: number; readonly crop?: number };
  /** Files beside the module the film reads, copied with the recorder. */
  readonly dataFiles?: readonly string[];
}

/**
 * One entry of the History a film must leave: [label, the recipe paths it wrote], one step exactly; or one
 * entry made in the film by several steps (a preset set slider by slider): each step one of `steps` (its
 * label begins with the slider's, it writes `path` at `value` and otherwise only what `fields` holds), and
 * all of them together write exactly `fields`, the entry's.
 */
export type HistoryEntry =
  | readonly [string, Readonly<Record<string, unknown>>]
  | {
      readonly replaces: string;
      readonly fields: Readonly<Record<string, unknown>>;
      readonly steps: readonly { readonly label: string; readonly path: string; readonly value: unknown }[];
    };

const FILMS: Readonly<Record<string, Film>> = { oranges, cocktail, statue };

/** The film `REDDIT_AD_FILM` names, the oranges by default. */
export function chosenFilm(name = process.env.REDDIT_AD_FILM || 'oranges'): Film {
  const film = FILMS[name];
  if (!film) throw new Error(`REDDIT_AD_FILM must be one of ${Object.keys(FILMS).join(', ')}, not ${name}`);
  return film;
}
