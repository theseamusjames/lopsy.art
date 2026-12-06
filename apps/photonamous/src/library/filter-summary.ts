/**
 * The words for the gallery's filters (`FacetFilter`): the six kinds and
 * their names, each kind's value text, and the Filter button's label, the
 * one rule the desktop row and the phone's bar both show. Pure.
 *
 * The rule, everywhere a kind's value is shown: one value shows its name
 * (short: `4★+`, `Edited`, `Red`, `JPEG`, a camera or lens name); two or
 * more show `N selected`; none shows nothing (null). The Filter button:
 * nothing set reads `Filter` (muted); one kind set reads that kind's value
 * text; two or more kinds read `N filters` (kinds, not values).
 */

import type { ImageFormat } from '@lopsy/photos-core/library/types';
import type { LabelChoice } from '@lopsy/photos-core/search/rules';
import type { FacetFilter } from './finding';

/** A kind of filter: one field of `FacetFilter`. */
export type FilterKind = 'rating' | 'label' | 'edited' | 'format' | 'camera' | 'lens';

/** The kinds in the order every list shows them. */
export const FILTER_KINDS: readonly FilterKind[] = ['rating', 'label', 'edited', 'format', 'camera', 'lens'];

export const FILTER_KIND_NAMES: Readonly<Record<FilterKind, string>> = {
  rating: 'Rating',
  label: 'Colour label',
  edited: 'Edits',
  format: 'File type',
  camera: 'Camera',
  lens: 'Lens',
};

/** A label choice's name, in lists, on the Filter button and as a group's title. */
export const LABEL_WORDS: Readonly<Record<LabelChoice, string>> = {
  red: 'Red',
  yellow: 'Yellow',
  green: 'Green',
  blue: 'Blue',
  purple: 'Purple',
  none: 'No label',
};

/** A file type's name in the File type list and on the Filter button. */
export const FORMAT_WORDS: Readonly<Record<ImageFormat, string>> = {
  raf: 'RAW (Fujifilm)',
  dng: 'RAW (DNG)',
  arw: 'RAW (Sony)',
  cr2: 'RAW (Canon)',
  nef: 'RAW (Nikon)',
  jpeg: 'JPEG',
  png: 'PNG',
  webp: 'WebP',
  avif: 'AVIF',
  heic: 'HEIC/HEIF',
  jxl: 'JPEG XL',
  lopsy: 'Lopsy document',
};

/** A minimum rating, short: "4★+". */
export function ratingShortWords(minRating: number): string {
  return `${minRating}★+`;
}

/** A minimum rating as a screen reader should say it: "4 stars or more". */
export function ratingSpokenWords(minRating: number): string {
  return `${minRating} star${minRating === 1 ? '' : 's'} or more`;
}

/** The names of the values a kind is set to, short form; empty when the kind is not set. */
export function filterValueNames(f: FacetFilter, kind: FilterKind): readonly string[] {
  switch (kind) {
    case 'rating':
      return f.minRating === null ? [] : [ratingShortWords(f.minRating)];
    case 'label':
      return f.labels.map((l) => LABEL_WORDS[l]);
    case 'edited':
      return f.edited === null ? [] : [f.edited ? 'Edited' : 'Not edited'];
    case 'format':
      return f.formats.map((x) => FORMAT_WORDS[x]);
    case 'camera':
      return f.cameras;
    case 'lens':
      return f.lenses;
  }
}

/** Whether the kind narrows the photos. */
export function isFilterKindSet(f: FacetFilter, kind: FilterKind): boolean {
  return filterValueNames(f, kind).length > 0;
}

/** A kind's value text: its one value's short name, `N selected` for more, null when not set. */
export function filterValueText(f: FacetFilter, kind: FilterKind): string | null {
  const names = filterValueNames(f, kind);
  if (names.length === 0) return null;
  if (names.length === 1) return names[0] ?? null;
  return `${names.length} selected`;
}

/** `filterValueText` as a screen reader should hear it: the same, but a rating's stars in words. */
export function filterValueSpoken(f: FacetFilter, kind: FilterKind): string | null {
  if (kind === 'rating') return f.minRating === null ? null : ratingSpokenWords(f.minRating);
  return filterValueText(f, kind);
}

/** How many kinds are set: the `N` of `N filters`; none set turns the panel's `Clear all` off. */
export function filterKindsSet(f: FacetFilter): number {
  return FILTER_KINDS.filter((kind) => isFilterKindSet(f, kind)).length;
}

export interface FilterButtonLabel {
  /** What the button shows: `Filter`, a value (`4★+`, `Edited`), `2 selected` or `3 filters`. Long names are cut by the button's CSS, not here. */
  readonly text: string;
  /** True for `Filter` with nothing set: shown in the muted text colour. */
  readonly isMuted: boolean;
  /** The button's accessible name: "Filter", "Filter: Rating, 4 stars or more", "Filter: Lens, 2 selected", "Filter: 3 filters". */
  readonly ariaLabel: string;
}

/** The Filter button's label, desktop and phone alike. */
export function filterButtonLabel(f: FacetFilter): FilterButtonLabel {
  const set = FILTER_KINDS.filter((kind) => isFilterKindSet(f, kind));
  const [only] = set;
  if (only === undefined) return { text: 'Filter', isMuted: true, ariaLabel: 'Filter' };
  if (set.length > 1) {
    const text = `${set.length} filters`;
    return { text, isMuted: false, ariaLabel: `Filter: ${text}` };
  }
  const text = filterValueText(f, only) ?? '';
  const spoken = filterValueSpoken(f, only) ?? text;
  return { text, isMuted: false, ariaLabel: `Filter: ${FILTER_KIND_NAMES[only]}, ${spoken}` };
}
