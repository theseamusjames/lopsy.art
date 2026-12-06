import { describe, expect, it } from 'vitest';
import { NO_FACETS, type FacetFilter } from './finding';
import {
  FILTER_KIND_NAMES,
  FILTER_KINDS,
  filterButtonLabel,
  filterKindsSet,
  filterValueSpoken,
  filterValueText,
  isFilterKindSet,
} from './filter-summary';

const with_ = (f: Partial<FacetFilter>): FacetFilter => ({ ...NO_FACETS, ...f });

describe('the filter kinds', () => {
  it('lists the six kinds in the order the panels show them', () => {
    expect(FILTER_KINDS.map((k) => FILTER_KIND_NAMES[k])).toEqual(['Rating', 'Colour label', 'Edits', 'File type', 'Camera', 'Lens']);
  });
});

describe('a kind’s value text', () => {
  it('is null for a kind not set', () => {
    for (const kind of FILTER_KINDS) {
      expect(filterValueText(NO_FACETS, kind)).toBeNull();
      expect(isFilterKindSet(NO_FACETS, kind)).toBe(false);
    }
  });

  it('names one value, short', () => {
    expect(filterValueText(with_({ minRating: 4 }), 'rating')).toBe('4★+');
    expect(filterValueText(with_({ edited: true }), 'edited')).toBe('Edited');
    expect(filterValueText(with_({ edited: false }), 'edited')).toBe('Not edited');
    expect(filterValueText(with_({ labels: ['red'] }), 'label')).toBe('Red');
    expect(filterValueText(with_({ labels: ['none'] }), 'label')).toBe('No label');
    expect(filterValueText(with_({ formats: ['jpeg'] }), 'format')).toBe('JPEG');
    expect(filterValueText(with_({ cameras: ['X-T5'] }), 'camera')).toBe('X-T5');
    expect(filterValueText(with_({ lenses: ['XF23mmF1.4 R'] }), 'lens')).toBe('XF23mmF1.4 R');
  });

  it('counts two or more values, the same for every kind', () => {
    expect(filterValueText(with_({ lenses: ['a', 'b'] }), 'lens')).toBe('2 selected');
    expect(filterValueText(with_({ cameras: ['a', 'b', 'c'] }), 'camera')).toBe('3 selected');
    expect(filterValueText(with_({ labels: ['red', 'blue'] }), 'label')).toBe('2 selected');
    expect(filterValueText(with_({ formats: ['jpeg', 'raf'] }), 'format')).toBe('2 selected');
  });

  it('says a rating in words for a screen reader', () => {
    expect(filterValueSpoken(with_({ minRating: 1 }), 'rating')).toBe('1 star or more');
    expect(filterValueSpoken(with_({ minRating: 4 }), 'rating')).toBe('4 stars or more');
    expect(filterValueSpoken(NO_FACETS, 'rating')).toBeNull();
    expect(filterValueSpoken(with_({ edited: true }), 'edited')).toBe('Edited');
  });
});

describe('the Filter button', () => {
  it('reads Filter, muted, with nothing set', () => {
    expect(filterButtonLabel(NO_FACETS)).toEqual({ text: 'Filter', isMuted: true, ariaLabel: 'Filter' });
    expect(filterKindsSet(NO_FACETS)).toBe(0);
  });

  it('shows the one value of the one kind set', () => {
    expect(filterButtonLabel(with_({ edited: false }))).toEqual({ text: 'Not edited', isMuted: false, ariaLabel: 'Filter: Edits, Not edited' });
    expect(filterButtonLabel(with_({ minRating: 4 }))).toEqual({ text: '4★+', isMuted: false, ariaLabel: 'Filter: Rating, 4 stars or more' });
  });

  it('shows N selected for one kind with several values', () => {
    expect(filterButtonLabel(with_({ lenses: ['a', 'b'] })).text).toBe('2 selected');
    expect(filterButtonLabel(with_({ lenses: ['a', 'b'] })).ariaLabel).toBe('Filter: Lens, 2 selected');
  });

  it('counts kinds, not values, when two or more kinds are set', () => {
    const f = with_({ minRating: 3, cameras: ['a', 'b'], labels: ['red'] });
    expect(filterKindsSet(f)).toBe(3);
    expect(filterButtonLabel(f)).toEqual({ text: '3 filters', isMuted: false, ariaLabel: 'Filter: 3 filters' });
  });
});
