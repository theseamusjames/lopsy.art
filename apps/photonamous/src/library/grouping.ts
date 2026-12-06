/**
 * Groups in the gallery: the grid's tiles cut by one field (day, month,
 * year, camera, lens, rating or colour label), never combined or nested,
 * and which of them the grid shows. Pure; the caller memoises the answer
 * on the find result, as it does the find (app/hooks.ts `useGridShown`).
 *
 * - Tiles inside a group keep the grid's order (Order).
 * - The groups: dates newest first, oldest first when Order is Date taken
 *   ascending; cameras and lenses A to Z; ratings highest first; colour
 *   labels in the app's label order. The group for a missing value
 *   (Unknown camera, Unknown lens, No rating, No label, Unknown date)
 *   comes last.
 * - Dates are the capture date, else the import date, read as the date
 *   collection reads them (asset-query.ts): a prefix of the stored string,
 *   never a Date, so a photo is in the day its camera wrote, whatever the
 *   time zone here.
 * - A tile goes with its photo: a version tile with the photo it is a
 *   version of; a burst's other shots and a stack's documents, shown while
 *   it is open, with the photo they follow (`FindResult.attachedTo`).
 */

import { COLOR_LABELS, type Asset, type AssetId, type LibraryView } from '@lopsy/photos-core/library/types';
import { cameraName } from '@lopsy/photos-core/search/asset-fields';
import type { SortOrder } from './asset-query';
import { datePrefixLabel, type FindResult } from './finding';
import { LABEL_WORDS } from './filter-summary';
import { parseItem, type ItemId } from './items';

/** What the grid's tiles are grouped by; 'none' shows one ungrouped grid. */
export type GroupBy = 'none' | 'day' | 'month' | 'year' | 'camera' | 'lens' | 'rating' | 'label';

/** How groups are shown on a wide window: one grid cut into sections, or a tab per group. A phone always shows sections. */
export type GroupsAs = 'sections' | 'tabs';

export const GROUP_NAMES: Readonly<Record<GroupBy, string>> = {
  none: 'No groups',
  day: 'Day',
  month: 'Month',
  year: 'Year',
  camera: 'Camera',
  lens: 'Lens',
  rating: 'Rating',
  label: 'Colour label',
};

/** The groupings in the order the Group menu and the phone's Group tab list them, No groups first. */
export const GROUP_CHOICES: readonly GroupBy[] = ['none', 'day', 'month', 'year', 'camera', 'lens', 'rating', 'label'];

export const GROUPS_AS_NAMES: Readonly<Record<GroupsAs, string>> = { sections: 'Sections', tabs: 'Tabs' };

/** The phone's Group button: "By month", "By colour label"; null with no grouping (the button then reads a muted "Group"). */
export function groupButtonWords(groupBy: GroupBy): string | null {
  return groupBy === 'none' ? null : `By ${GROUP_NAMES[groupBy].toLowerCase()}`;
}

/** One group of tiles. */
export interface ItemGroup {
  /** Stable while the group's value is the same: `month:2026-11`, `camera:X-T5`, `rating:4`; the missing value's is `<groupBy>:` (`lens:`). What the store keeps for a tab. */
  readonly key: string;
  /** "November 2026", "14 November 2026", "2026", the camera or lens name, "★★★★", "Red", "Unknown camera". */
  readonly title: string;
  /** For chips and tabs: "Nov 2026", "14 Nov 2026"; the title where it is short already. */
  readonly shortTitle: string;
  /** The title as a screen reader should hear it: "4 stars" for "★★★★"; else the title. */
  readonly spokenTitle: string;
  /** The group of the photos with no value (Unknown camera, No rating…). */
  readonly isUnknown: boolean;
  /** Its tiles, in the grid's order. */
  readonly ids: readonly ItemId[];
  /** How many tiles: `ids.length`, the N of "N photos" and "Select all N". */
  readonly count: number;
  /** Where its first tile is in the grouped order (`GridShown.allIds`). */
  readonly start: number;
}

/** What the grouping reads of a find result. */
export type GroupSource = Pick<FindResult, 'ids' | 'attachedTo'>;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const nameCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** A grouping's value for a photo as stored, before it is checked: '' for none; a date's whole day, cut by `checkedValue`. */
function rawValue(groupBy: Exclude<GroupBy, 'none'>, asset: Asset): string {
  switch (groupBy) {
    case 'day':
    case 'month':
    case 'year':
      return (asset.capturedAt ?? asset.importedAt).slice(0, 10);
    case 'camera':
      return cameraName(asset);
    case 'lens':
      return asset.lens ?? '';
    case 'rating':
      return asset.rating === 0 ? '' : String(asset.rating);
    case 'label':
      return asset.label ?? '';
  }
}

/** Whether a 'YYYY-MM-DD' is a day: the date tree leaves out what is not (a camera's '0000:00:00'), so the grouping calls it Unknown date. */
function isDay(day: string): boolean {
  if (!DAY.test(day)) return false;
  const month = Number(day.slice(5, 7));
  const date = Number(day.slice(8, 10));
  return month >= 1 && month <= 12 && date >= 1 && date <= 31;
}

/** The group's value for a raw value: itself (a date cut to the month or year), or '' (the unknown group) where it is not a usable one. */
function checkedValue(groupBy: Exclude<GroupBy, 'none'>, raw: string): string {
  switch (groupBy) {
    case 'day':
      return isDay(raw) ? raw : '';
    case 'month':
      return isDay(raw) ? raw.slice(0, 7) : '';
    case 'year':
      return isDay(raw) ? raw.slice(0, 4) : '';
    default:
      return raw;
  }
}

function shortDate(prefix: string): string {
  const [y, m, d] = prefix.split('-');
  const month = m ? SHORT_MONTHS[Number(m) - 1] : undefined;
  if (d && month) return `${Number(d)} ${month} ${y}`;
  if (month) return `${month} ${y}`;
  return y ?? prefix;
}

const UNKNOWN_TITLES: Readonly<Record<Exclude<GroupBy, 'none'>, string>> = {
  day: 'Unknown date',
  month: 'Unknown date',
  year: 'Unknown date',
  camera: 'Unknown camera',
  lens: 'Unknown lens',
  rating: 'No rating',
  label: 'No label',
};

function titles(groupBy: Exclude<GroupBy, 'none'>, value: string): Pick<ItemGroup, 'title' | 'shortTitle' | 'spokenTitle'> {
  const same = (title: string) => ({ title, shortTitle: title, spokenTitle: title });
  if (value === '') return same(UNKNOWN_TITLES[groupBy]);
  switch (groupBy) {
    case 'day':
    case 'month':
    case 'year': {
      const title = datePrefixLabel(value);
      return { title, shortTitle: shortDate(value), spokenTitle: title };
    }
    case 'rating': {
      const n = Number(value);
      const stars = '★'.repeat(n);
      return { title: stars, shortTitle: stars, spokenTitle: `${n} star${n === 1 ? '' : 's'}` };
    }
    case 'label':
      return same(LABEL_WORDS[value as keyof typeof LABEL_WORDS] ?? value);
    case 'camera':
    case 'lens':
      return same(value);
  }
}

/** The order of two groups' values (neither the unknown one). */
function compareValues(groupBy: Exclude<GroupBy, 'none'>, sort: SortOrder, a: string, b: string): number {
  switch (groupBy) {
    case 'day':
    case 'month':
    case 'year': {
      const oldestFirst = sort.key === 'captured' && !sort.descending;
      const c = a < b ? -1 : a > b ? 1 : 0;
      return oldestFirst ? c : -c;
    }
    case 'camera':
    case 'lens':
      return nameCollator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
    case 'rating':
      return Number(b) - Number(a);
    case 'label':
      return COLOR_LABELS.indexOf(a as (typeof COLOR_LABELS)[number]) - COLOR_LABELS.indexOf(b as (typeof COLOR_LABELS)[number]);
  }
}

/** Follows `attachedTo` to the photo whose group a tile's photo goes in; only to photos the grid shows. */
function ownerOf(assetId: AssetId, attachedTo: ReadonlyMap<AssetId, AssetId>, shown: ReadonlySet<AssetId> | null): AssetId {
  let id = assetId;
  // A document in an open stack behind a shot in an open burst is two steps from the cover; more never happens, the bound guards a bad map.
  for (let step = 0; step < 4; step++) {
    const next = attachedTo.get(id);
    if (next === undefined || next === id || (shown !== null && !shown.has(next))) break;
    id = next;
  }
  return id;
}

/**
 * The groups of the grid's tiles, in display order; empty for 'none'.
 * One pass over the tiles (a string slice and a map lookup each), then a
 * sort of the groups alone. `found.ids` are the grid's tiles in order,
 * after the find, the sort, the stacks and the bursts.
 */
export function groupItems(found: GroupSource, view: Pick<LibraryView, 'assets'>, groupBy: GroupBy, sort: SortOrder): ItemGroup[] {
  if (groupBy === 'none' || found.ids.length === 0) return [];
  const { attachedTo } = found;
  let shown: Set<AssetId> | null = null;
  if (attachedTo.size > 0) {
    shown = new Set();
    for (const id of found.ids) shown.add(parseItem(id).assetId);
  }
  /** Tiles by checked value; a raw value is checked once, then found by `byRaw`. */
  const byValue = new Map<string, ItemId[]>();
  const byRaw = new Map<string, ItemId[]>();
  for (const id of found.ids) {
    const { assetId } = parseItem(id);
    const owner = attachedTo.size > 0 ? ownerOf(assetId, attachedTo, shown) : assetId;
    const asset = view.assets.get(owner);
    const raw = asset ? rawValue(groupBy, asset) : '';
    let list = byRaw.get(raw);
    if (!list) {
      const value = checkedValue(groupBy, raw);
      list = byValue.get(value);
      if (!list) {
        list = [];
        byValue.set(value, list);
      }
      byRaw.set(raw, list);
    }
    list.push(id);
  }
  const values = [...byValue.keys()].sort((a, b) => {
    if (a === '' || b === '') return a === b ? 0 : a === '' ? 1 : -1;
    return compareValues(groupBy, sort, a, b);
  });
  const groups: ItemGroup[] = [];
  let start = 0;
  for (const value of values) {
    const ids = byValue.get(value) ?? [];
    groups.push({ key: `${groupBy}:${value}`, ...titles(groupBy, value), isUnknown: value === '', ids, count: ids.length, start });
    start += ids.length;
  }
  return groups;
}

/** What the grid shows, given the groups and the tab on show. */
export interface GridShown {
  /** The groups, in display order; empty with no grouping. What the tab strip and the phone's chips list. */
  readonly groups: readonly ItemGroup[];
  /** Every tile in the order shown, before a tab narrows it: All's tiles (their count is All's). With no grouping, the find result's own `ids` array. */
  readonly allIds: readonly ItemId[];
  /** The tab on show: a group's key, or null for All. Null whenever tabs are not shown, and when the stored tab's group is gone (it falls back to All). */
  readonly tab: string | null;
  /** The groups the grid draws as sections, each with its header: every group, except while one tab is on show (none then). */
  readonly sections: readonly ItemGroup[];
  /** The tiles the grid shows, in order: `allIds`, or the tab's group's. What `useOrderedIds` gives the viewers, the keys and selection. */
  readonly ids: readonly ItemId[];
}

export interface ShownOptions {
  readonly groupBy: GroupBy;
  readonly sort: SortOrder;
  /** Whether groups show as tabs here: Groups as is Tabs and the window is not a phone's. */
  readonly asTabs: boolean;
  /** The tab the store holds (`UiState.groupTab`), maybe of a group that is gone. */
  readonly tab: string | null;
}

/**
 * The grid's tiles, grouped and narrowed to the tab on show. With no
 * grouping the answer holds the find result's own `ids`, so the grid, the
 * viewers and the selection see exactly what they saw before groups.
 */
export function gridShown(found: GroupSource, view: Pick<LibraryView, 'assets'>, options: ShownOptions): GridShown {
  const groups = groupItems(found, view, options.groupBy, options.sort);
  if (groups.length === 0) return { groups, allIds: found.ids, tab: null, sections: groups, ids: found.ids };
  const allIds = groups.length === 1 ? (groups[0]?.ids ?? []) : groups.flatMap((g) => g.ids);
  const picked = options.asTabs && options.tab !== null ? groups.find((g) => g.key === options.tab) : undefined;
  if (picked) return { groups, allIds, tab: picked.key, sections: [], ids: picked.ids };
  return { groups, allIds, tab: null, sections: groups, ids: allIds };
}
