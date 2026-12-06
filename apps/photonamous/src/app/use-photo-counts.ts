import { useMemo } from 'react';
import { useFacets, useGridShown } from './hooks';
import { useUi } from './store';
import { itemAssets } from '../library/items';
import { hasFacets } from '../library/finding';
import { filterCountWords } from '../library/filter-choices';

export interface PhotoCounts {
  /** Photos the grid shows, every group (a tab narrows the grid, not the filters): the N of "Show N photos". */
  readonly shown: number;
  /** "13 of 1,284 photos", or "1,284 photos" with no filter set (`filterCountWords`). */
  readonly words: string;
}

/**
 * The counts the filter controls show. Photos, not tiles, as the grid's
 * toolbar counts them: an open stack's version tiles are versions of
 * photos already counted. The "of M" is what the collection and text give
 * before the filters; with bursts grouped a tile stands for several photos
 * and the two would not count the same things, so it is left out.
 */
export function usePhotoCounts(): PhotoCounts {
  const { allIds } = useGridShown();
  const { total } = useFacets();
  const isFiltered = hasFacets(useUi((s) => s.facets));
  const isComparable = !useUi((s) => s.groupBursts);
  const shown = useMemo(() => itemAssets(allIds).length, [allIds]);
  return { shown, words: filterCountWords(shown, total, isFiltered, isComparable) };
}
