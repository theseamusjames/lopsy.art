import { describe, expect, it } from 'vitest';
import type { Facets } from '@lopsy/photos-core/search/facets';
import { NO_FACETS, type FacetFilter } from './finding';
import {
  barFraction,
  filterChoices,
  filterCountWords,
  findChoices,
  firstSetKind,
  hasFindField,
  largestCount,
  toggleFilterChoice,
  type FilterChoice,
} from './filter-choices';

const with_ = (f: Partial<FacetFilter>): FacetFilter => ({ ...NO_FACETS, ...f });

const COUNTS: Facets = {
  camera: [
    { value: 'X-T5', count: 9 },
    { value: 'A7 IV', count: 3 },
  ],
  lens: [{ value: 'XF33mm', count: 9 }],
  rating: [
    { value: 0, count: 2 },
    { value: 1, count: 1 },
    { value: 2, count: 0 },
    { value: 3, count: 4 },
    { value: 4, count: 3 },
    { value: 5, count: 2 },
  ],
  label: [
    { value: 'red', count: 1 },
    { value: 'yellow', count: 0 },
    { value: 'green', count: 2 },
    { value: 'blue', count: 0 },
    { value: 'purple', count: 0 },
    { value: 'none', count: 9 },
  ],
  format: [
    { value: 'raf', count: 8 },
    { value: 'jpeg', count: 4 },
  ],
  edited: { edited: 5, unedited: 7 },
  total: 12,
};

describe('a kind’s choices', () => {
  it('counts a rating as a minimum, one to five stars', () => {
    const choices = filterChoices('rating', COUNTS, with_({ minRating: 4 }));
    expect(choices.map((c) => [c.key, c.count, c.isOn])).toEqual([
      ['1', 10, false],
      ['2', 9, false],
      ['3', 9, false],
      ['4', 5, true],
      ['5', 2, false],
    ]);
    expect(choices[3]?.name).toBe('★★★★ or more');
    expect(choices[3]?.spoken).toBe('4 stars or more');
  });

  it('lists Edited and Not edited with their counts', () => {
    expect(filterChoices('edited', COUNTS, with_({ edited: false })).map((c) => [c.name, c.count, c.isOn])).toEqual([
      ['Edited', 5, false],
      ['Not edited', 7, true],
    ]);
  });

  it('names labels and file types in words', () => {
    expect(filterChoices('label', COUNTS, NO_FACETS).map((c) => c.name)).toEqual(['Red', 'Yellow', 'Green', 'Blue', 'Purple', 'No label']);
    expect(filterChoices('format', COUNTS, with_({ formats: ['jpeg'] })).map((c) => [c.name, c.isOn])).toEqual([
      ['RAW (Fujifilm)', false],
      ['JPEG', true],
    ]);
  });

  it('keeps a set value the counts no longer have, with 0, so it can be unticked', () => {
    const choices = filterChoices('camera', COUNTS, with_({ cameras: ['Z 8'] }));
    expect(choices.map((c) => [c.key, c.count, c.isOn])).toEqual([
      ['X-T5', 9, false],
      ['A7 IV', 3, false],
      ['Z 8', 0, true],
    ]);
  });
});

describe('ticking a choice', () => {
  it('adds and removes a value of a list kind', () => {
    const one = toggleFilterChoice(NO_FACETS, 'lens', 'XF33mm');
    expect(one.lenses).toEqual(['XF33mm']);
    expect(toggleFilterChoice(one, 'lens', 'XF33mm').lenses).toEqual([]);
    expect(toggleFilterChoice(NO_FACETS, 'label', 'none').labels).toEqual(['none']);
    expect(toggleFilterChoice(NO_FACETS, 'format', 'dng').formats).toEqual(['dng']);
  });

  it('keeps Rating and Edits single: another value replaces, the one on clears', () => {
    const four = toggleFilterChoice(NO_FACETS, 'rating', '4');
    expect(four.minRating).toBe(4);
    expect(toggleFilterChoice(four, 'rating', '2').minRating).toBe(2);
    expect(toggleFilterChoice(four, 'rating', '4').minRating).toBeNull();
    const edited = toggleFilterChoice(NO_FACETS, 'edited', 'edited');
    expect(edited.edited).toBe(true);
    expect(toggleFilterChoice(edited, 'edited', 'unedited').edited).toBe(false);
    expect(toggleFilterChoice(edited, 'edited', 'edited').edited).toBeNull();
  });

  it('ignores a key that is not one of the kind’s values', () => {
    expect(toggleFilterChoice(NO_FACETS, 'rating', '9')).toBe(NO_FACETS);
    expect(toggleFilterChoice(NO_FACETS, 'label', 'orange')).toBe(NO_FACETS);
    expect(toggleFilterChoice(NO_FACETS, 'format', 'gif')).toBe(NO_FACETS);
    expect(toggleFilterChoice(NO_FACETS, 'edited', 'maybe')).toBe(NO_FACETS);
  });
});

describe('the find field and the bars', () => {
  const many: FilterChoice[] = Array.from({ length: 9 }, (_, i) => ({ key: `L${i}`, name: `Lens ${i}`, spoken: null, count: i, isOn: false }));

  it('shows a find field only for more than eight choices', () => {
    expect(hasFindField(many)).toBe(true);
    expect(hasFindField(many.slice(0, 8))).toBe(false);
  });

  it('finds by part of the name, ignoring case', () => {
    expect(findChoices(many, ' lens 3').map((c) => c.key)).toEqual(['L3']);
    expect(findChoices(many, '')).toBe(many);
  });

  it('scales each bar to the largest count of the kind', () => {
    const largest = largestCount(many);
    expect(largest).toBe(8);
    expect(barFraction(4, largest)).toBe(0.5);
    expect(barFraction(8, largest)).toBe(1);
    expect(barFraction(3, 0)).toBe(0);
  });
});

describe('the panel', () => {
  it('opens on the first kind set, else Rating', () => {
    expect(firstSetKind(NO_FACETS)).toBe('rating');
    expect(firstSetKind(with_({ lenses: ['XF33mm'], formats: ['jpeg'] }))).toBe('format');
  });

  it('says how many photos the filters leave of how many', () => {
    expect(filterCountWords(13, 1284, true, true)).toBe(`13 of ${(1284).toLocaleString()} photos`);
    expect(filterCountWords(1284, 1284, false, true)).toBe(`${(1284).toLocaleString()} photos`);
    expect(filterCountWords(1, 3, true, false)).toBe('1 photo');
  });
});
