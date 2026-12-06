/**
 * One filter kind's choices, as the desktop filter panel and the phone's
 * Filter tab list them: each value with its count over what the collection
 * and text leave (`Facets`), whether it is on, and what ticking it does to
 * the `FacetFilter`. Pure.
 *
 * Rating and Edits stay single choices, as the model has them: ticking the
 * one that is on clears the kind. A value that is set but no longer among
 * the counts (the search took its photos away) is still listed, with 0, so
 * it can be unticked where it was ticked.
 */

import type { Facets } from '@lopsy/photos-core/search/facets';
import type { ImageFormat } from '@lopsy/photos-core/library/types';
import type { LabelChoice } from '@lopsy/photos-core/search/rules';
import { toggleValue, type FacetFilter } from './finding';
import { FILTER_KINDS, FORMAT_WORDS, isFilterKindSet, LABEL_WORDS, ratingSpokenWords, type FilterKind } from './filter-summary';

export interface FilterChoice {
  /** The value, as `toggleFilterChoice` takes it: a camera or lens name, a format, a label, '1' to '5', 'edited' or 'unedited'. */
  readonly key: string;
  /** What the list shows: "★★★★ or more", "Edited", "Red", "JPEG", a camera or lens name. */
  readonly name: string;
  /** The name as a screen reader should hear it: "4 stars or more"; null where it is the name. */
  readonly spoken: string | null;
  /** Photos with this value among what the collection and text leave; for a rating, those with at least that many stars. */
  readonly count: number;
  readonly isOn: boolean;
}

/** A kind lists a find field above its choices when it has more than this many. */
export const FIND_FIELD_AFTER = 8;

const RATINGS = [1, 2, 3, 4, 5] as const;

function isLabelChoice(key: string): key is LabelChoice {
  return Object.hasOwn(LABEL_WORDS, key);
}

function isImageFormat(key: string): key is ImageFormat {
  return Object.hasOwn(FORMAT_WORDS, key);
}

/** Counted values, then the set ones the counts no longer have, with 0. */
function listed(counts: readonly { readonly value: string; readonly count: number }[], set: readonly string[], name: (value: string) => string): FilterChoice[] {
  const out: FilterChoice[] = counts.map((c) => ({ key: c.value, name: name(c.value), spoken: null, count: c.count, isOn: set.includes(c.value) }));
  for (const value of set) {
    if (!counts.some((c) => c.value === value)) out.push({ key: value, name: name(value), spoken: null, count: 0, isOn: true });
  }
  return out;
}

/** A kind's choices in the order the lists show them, each with its count and whether it is on. */
export function filterChoices(kind: FilterKind, counts: Facets, f: FacetFilter): FilterChoice[] {
  switch (kind) {
    case 'rating':
      return RATINGS.map((n) => ({
        key: String(n),
        name: `${'★'.repeat(n)} or more`,
        spoken: ratingSpokenWords(n),
        count: counts.rating.filter((r) => r.value >= n).reduce((sum, r) => sum + r.count, 0),
        isOn: f.minRating === n,
      }));
    case 'edited':
      return [
        { key: 'edited', name: 'Edited', spoken: null, count: counts.edited.edited, isOn: f.edited === true },
        { key: 'unedited', name: 'Not edited', spoken: null, count: counts.edited.unedited, isOn: f.edited === false },
      ];
    case 'label':
      return listed(counts.label, f.labels, (v) => (isLabelChoice(v) ? LABEL_WORDS[v] : v));
    case 'format':
      return listed(counts.format, f.formats, (v) => (isImageFormat(v) ? FORMAT_WORDS[v] : v));
    case 'camera':
      return listed(counts.camera, f.cameras, (v) => v);
    case 'lens':
      return listed(counts.lens, f.lenses, (v) => v);
  }
}

/** The filter with one choice ticked or unticked; a single-choice kind's other value is replaced, its own cleared. */
export function toggleFilterChoice(f: FacetFilter, kind: FilterKind, key: string): FacetFilter {
  switch (kind) {
    case 'rating': {
      const n = Number(key);
      if (!Number.isInteger(n) || n < 1 || n > 5) return f;
      return { ...f, minRating: f.minRating === n ? null : n };
    }
    case 'edited': {
      if (key !== 'edited' && key !== 'unedited') return f;
      const value = key === 'edited';
      return { ...f, edited: f.edited === value ? null : value };
    }
    case 'label':
      return isLabelChoice(key) ? { ...f, labels: toggleValue(f.labels, key) } : f;
    case 'format':
      return isImageFormat(key) ? { ...f, formats: toggleValue(f.formats, key) } : f;
    case 'camera':
      return { ...f, cameras: toggleValue(f.cameras, key) };
    case 'lens':
      return { ...f, lenses: toggleValue(f.lenses, key) };
  }
}

/** Whether a kind's list has a find field: only a long one. */
export function hasFindField(choices: readonly FilterChoice[]): boolean {
  return choices.length > FIND_FIELD_AFTER;
}

/** The choices whose name holds the text, ignoring case; all of them for blank text. */
export function findChoices(choices: readonly FilterChoice[], text: string): readonly FilterChoice[] {
  const wanted = text.trim().toLocaleLowerCase();
  if (wanted === '') return choices;
  return choices.filter((c) => c.name.toLocaleLowerCase().includes(wanted) || (c.spoken?.toLocaleLowerCase().includes(wanted) ?? false));
}

/** The largest count among a kind's choices: what the bars are scaled to (every choice, not only those a find leaves). */
export function largestCount(choices: readonly FilterChoice[]): number {
  return choices.reduce((max, c) => Math.max(max, c.count), 0);
}

/** A choice's bar, 0 to 1 of the kind's largest count. */
export function barFraction(count: number, largest: number): number {
  return largest <= 0 ? 0 : Math.min(Math.max(count / largest, 0), 1);
}

/** The kind the filter panel opens on: the first that is set, else the first. */
export function firstSetKind(f: FacetFilter): FilterKind {
  return FILTER_KINDS.find((kind) => isFilterKindSet(f, kind)) ?? 'rating';
}

/**
 * The filter panel's count: "13 of 1,284 photos" while a filter narrows
 * them, else "1,284 photos". `shown` counts the photos the grid shows,
 * `total` those the collection and text give. Only "N photos" when the two
 * do not count the same things (`isComparable` false: bursts grouped, a
 * tile then standing for several photos).
 */
export function filterCountWords(shown: number, total: number, isFiltered: boolean, isComparable: boolean): string {
  const photos = (n: number) => `${n.toLocaleString()} photo${n === 1 ? '' : 's'}`;
  if (!isFiltered || !isComparable) return photos(shown);
  return `${shown.toLocaleString()} of ${photos(total)}`;
}
