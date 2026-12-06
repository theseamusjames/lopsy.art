/** React hooks onto the open library. */

import { useCallback, useDeferredValue, useEffect, useState, useSyncExternalStore } from 'react';
import type { Asset, AssetId, LibrarySession, LibraryView, PreviewRef, SyncStatus, Version } from '@lopsy/photos-core/library/types';
import type { ImportItemState, ImportJob, ImportProgress } from '@lopsy/photos-core/import/types';
import type { ExportJob, ExportProgress, Library } from './backend';
import type { DownloadProgress, OriginalsDownload } from '@lopsy/photos-core/cache/keep-originals';
import { awaitsPreviews, previewTileState, type PreviewRefresher, type PreviewRefreshProgress, type PreviewTileState } from './preview-refresh';
import { useUi } from './store';
import { listExportPresets, listPresets } from '../library/presets-list';
import type { ExportPreset, Preset } from '@lopsy/photos-core/library/types';
import { facetCounts, findAssets, readsVersions, type FacetFilter, type FindResult } from '../library/finding';
import type { Facets } from '@lopsy/photos-core/search/facets';
import { parseTextQuery, TextIndex } from '@lopsy/photos-core/search/text';
import { readSavedSearches, type SavedSearch } from '@lopsy/photos-core/search/rules';
import { pairPartners, type Collection, type SortOrder } from '../library/asset-query';
import { peekPreviewUrl, requestPreviewUrl, setThumbnailView } from './preview-cache';
import { useStripWindow, type StripWindow } from './use-strip-window';
import { isReadDropped } from '../library/read-queue';
import { memoOne } from '../library/memo-one';
import { lopsyRefusalHere } from './lopsy-handoff';
import { parseItem, versionsByAsset, type ItemId } from '../library/items';
import { primaryItem } from './commands';
import { gridShown, type GridShown, type GroupBy, type ItemGroup } from '../library/grouping';
import { useIsMobile } from './mobile';

/** The library last open, kept for a component that renders once more while the library closes. */
let lastSession: LibrarySession | null = null;

/**
 * The open library. While it closes, a component still mounted can render
 * once more before App replaces the screen; it gets the library that was
 * open rather than an error that would blank the page.
 */
export function useSession(): LibrarySession {
  const connection = useUi((s) => s.connection);
  if (connection) {
    lastSession = connection.session;
    return connection.session;
  }
  if (lastSession) return lastSession;
  throw new Error('No library is open');
}

/** The library last open, for the same reason as `lastSession`. */
let lastLibrary: Library | null = null;

/** What the backend does for the open library, bound to it (backend.ts `Library`); kept while it closes as `useSession` is. */
export function useLibrary(): Library {
  const connection = useUi((s) => s.connection);
  if (connection) {
    lastLibrary = connection.library;
    return connection.library;
  }
  if (lastLibrary) return lastLibrary;
  throw new Error('No library is open');
}

export function useLibraryView(): LibraryView {
  const session = useSession();
  return useSyncExternalStore(
    (l) => session.subscribe(l),
    () => session.getView(),
  );
}

/**
 * A part of the library view: the caller re-renders only when the part's
 * object changes, not on every library change. `select` must give the same
 * object for the same input: a field of the view (`v.assets`), an entity
 * (`v.assets.get(id)`), a primitive, or a memo keyed on those.
 */
export function useLibrarySelector<T>(select: (view: LibraryView) => T): T {
  const session = useSession();
  return useSyncExternalStore(
    (l) => session.subscribe(l),
    () => select(session.getView()),
  );
}

export function useSyncStatus(): SyncStatus {
  const session = useSession();
  return useSyncExternalStore(
    (l) => session.subscribeSync(l),
    () => session.getSyncStatus(),
  );
}

export function useAsset(id: AssetId | null): Asset | null {
  return useLibrarySelector((view) => (id === null ? null : (view.assets.get(id) ?? null)));
}

/**
 * Why Edit in Lopsy cannot take the photo the one-photo commands act on
 * (commands.ts `primaryItem`), or null when it can or there is none.
 */
export function useLopsyRefusal(): string | null {
  const target = useUi((s) => primaryItem(s.selection));
  const asset = useLibrarySelector((view) => (target === null ? undefined : view.assets.get(parseItem(target).assetId)));
  return asset ? lopsyRefusalHere(asset) : null;
}

export function usePrimaryVersion(asset: Asset | null): Version | null {
  return useLibrarySelector((view) => (asset === null ? null : (view.versions.get(asset.primaryVersionId) ?? null)));
}

interface FindInputs {
  readonly collection: Collection;
  readonly sort: SortOrder;
  readonly text: string;
  readonly facets: FacetFilter;
  readonly groupBursts: boolean;
  readonly expanded: ReadonlySet<AssetId>;
}

interface FindMemo extends FindInputs {
  readonly session: LibrarySession;
  readonly assets: LibraryView['assets'];
  readonly albums: LibraryView['albums'];
  readonly savedSearches: readonly SavedSearch[];
  /** The versions map when the query reads versions (`readsVersions`), else null: an edit or a preview then finds nothing again. */
  readonly versions: LibraryView['versions'] | null;
  readonly result: FindResult;
}
let findMemo: FindMemo | null = null;

/** One text index per session, updated (incrementally) when the view changes. */
const textIndexes = new WeakMap<LibrarySession, TextIndex>();

const savedSearchesOf = memoOne((view: LibraryView) => [view.settings], readSavedSearches);

/** The library's saved searches, read once per settings change. */
export function useSavedSearches(): readonly SavedSearch[] {
  return useLibrarySelector(savedSearchesOf);
}

/**
 * The grid's result for these inputs, found again only when what it reads
 * changed: the photos, the albums, the saved searches, and the versions
 * only for a query that reads them.
 */
function findFor(session: LibrarySession, view: LibraryView, inputs: FindInputs): FindResult {
  const savedSearches = savedSearchesOf(view);
  const versions = readsVersions(inputs) ? view.versions : null;
  const m = findMemo;
  if (
    m &&
    m.session === session &&
    m.assets === view.assets &&
    m.albums === view.albums &&
    m.savedSearches === savedSearches &&
    m.versions === versions &&
    m.collection === inputs.collection &&
    m.sort === inputs.sort &&
    m.text === inputs.text &&
    m.facets === inputs.facets &&
    m.groupBursts === inputs.groupBursts &&
    m.expanded === inputs.expanded
  ) {
    return m.result;
  }
  const { text } = inputs;
  let textMatch: ((asset: Asset) => boolean) | null = null;
  if (text.trim() !== '') {
    let index = textIndexes.get(session);
    if (!index) {
      index = new TextIndex();
      textIndexes.set(session, index);
    }
    index.update(view);
    const query = parseTextQuery(text);
    const idx = index;
    textMatch = (asset) => idx.matches(asset.id, query);
  }
  // Last edited comes from each version's synced editedAt (findAssets' default).
  const result = findAssets(view, { ...inputs, savedSearches }, textMatch);
  findMemo = { ...inputs, session, assets: view.assets, albums: view.albums, savedSearches, versions, result };
  return result;
}

/** What the grid shows; computed once per change of what it reads, shared by every caller, and a caller re-renders only when it changes. */
export function useFindResult(): FindResult {
  const session = useSession();
  const collection = useUi((s) => s.collection);
  const sort = useUi((s) => s.sort);
  // The search field's text, deferred: each key shows in the field at once, and the grid follows when React has the time,
  // a query of tens of thousands of photos at a time rather than one per key.
  const text = useDeferredValue(useUi((s) => s.text));
  const facets = useUi((s) => s.facets);
  const groupBursts = useUi((s) => s.groupBursts);
  const expanded = useUi((s) => s.expandedBursts);
  return useLibrarySelector((view) => findFor(session, view, { collection, sort, text, facets, groupBursts, expanded }));
}

const facetsOf = memoOne(
  ({ base, view }: { base: readonly Asset[]; view: LibraryView }) => [base, view.versions],
  ({ base, view }) => facetCounts(base, view),
);

/** The filter bar's counts over what the collection and text leave, before the facets narrow it. */
export function useFacets(): Facets {
  const { base } = useFindResult();
  return useLibrarySelector((view) => facetsOf({ base, view }));
}

interface ShownInput {
  readonly found: FindResult;
  readonly view: LibraryView;
  readonly groupBy: GroupBy;
  readonly sort: SortOrder;
  readonly asTabs: boolean;
  readonly tab: string | null;
}

/** One answer per change of the find result or of the grouping's inputs, shared by every caller (they all ask with the same inputs). */
const shownOf = memoOne(
  ({ found, view, groupBy, sort, asTabs, tab }: ShownInput) => [found, view.assets, groupBy, sort, asTabs, tab],
  ({ found, view, groupBy, sort, asTabs, tab }) => gridShown(found, view, { groupBy, sort, asTabs, tab }),
);

/**
 * What the grid shows (library/grouping.ts `GridShown`): the find result
 * grouped by the store's `groupBy` and narrowed to the tab on show. Tabs
 * only on a wide window: a phone always shows sections. With no grouping
 * its `ids` are the find result's own.
 */
export function useGridShown(): GridShown {
  const found = useFindResult();
  const groupBy = useUi((s) => s.groupBy);
  const sort = useUi((s) => s.sort);
  const isMobile = useIsMobile();
  const asTabs = useUi((s) => s.groupsAs === 'tabs') && !isMobile;
  const tab = useUi((s) => s.groupTab);
  return useLibrarySelector((view) => shownOf({ found, view, groupBy, sort, asTabs, tab }));
}

/** The groups of what the grid shows, in display order; empty when grouping is off. The tab strip's and the phone's chips' list. */
export function useGroups(): readonly ItemGroup[] {
  return useGridShown().groups;
}

/** How many tiles there are before a tab narrows them: All's count. The same as `useOrderedIds().length` when no tab is on show. */
export function useAllCount(): number {
  return useGridShown().allIds.length;
}

/**
 * The tiles the grid shows, in order: grouped order when a grouping is
 * on, and only the tab's group while one tab is on show. The viewers, the
 * keys and the selection follow it, so they follow what is on screen.
 */
export function useOrderedIds(): readonly ItemId[] {
  return useGridShown().ids;
}

/** Live versions by asset (`versionsByAsset`), re-rendering only when a version changes. */
export function useVersionsByAsset(): ReadonlyMap<AssetId, readonly Version[]> {
  return useLibrarySelector(versionsByAsset);
}

const partnersOf = memoOne(
  (view: LibraryView) => [view.assets],
  (view) => pairPartners(view.assets),
);

/** RAW+JPEG partners both ways, once per change of the assets. */
export function usePairPartners(): ReadonlyMap<AssetId, AssetId> {
  return useLibrarySelector(partnersOf);
}

export interface PreviewUrlOptions {
  /** The asking tile's place in its list (the grid's item index, unless `list` names another): thumbnails nearest the view are read first. */
  readonly position?: number;
  /** False: show the preview if it is already here, but do not read it (a tile kept in the page out of view). */
  readonly load?: boolean;
  /** The list `position` is in, when it is not the grid: a strip's own (`useStripWindow`), whose view it reports. */
  readonly list?: string;
}

/**
 * An object URL for the preview, or null while it loads (or when there is
 * none). The read is given up when the component goes, or asks for another
 * preview, before the read's turn has come.
 */
export function usePreviewUrl(ref: PreviewRef | null, size: 'thumb' | 'screen', options: PreviewUrlOptions = {}): string | null {
  const library = useLibrary();
  const [loaded, setLoaded] = useState<{ key: string; url: string } | null>(null);
  const key = ref ? `${ref.fileId}|${ref.recipeHash}` : null;
  const peeked = ref ? peekPreviewUrl(size, ref) : undefined;
  const { position, load = true, list } = options;

  useEffect(() => {
    if (!ref || !key || peeked || !load) return;
    let live = true;
    const request = requestPreviewUrl(library, size, ref, position ?? null, list);
    request.promise
      .then((url) => {
        if (live) setLoaded({ key, url });
      })
      .catch((error: unknown) => {
        if (!isReadDropped(error)) console.warn('Preview failed', error);
      });
    return () => {
      live = false;
      request.release();
    };
    // The key stands for the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [library, size, key, peeked, load, position, list]);

  if (peeked) return peeked;
  return loaded && loaded.key === key ? loaded.url : null;
}

/**
 * A strip of library thumbnails that scrolls, lazy (`useStripWindow`): its
 * items' reads are placed by the strip's own view, given to the thumbnail
 * queue, and only those in or near view are read.
 */
export function useThumbnailStrip(): StripWindow {
  return useStripWindow(setThumbnailView);
}

/** Whether an import item has stopped moving (done, skipped or failed). */
export function isSettled(state: ImportItemState): boolean {
  return state === 'done' || state === 'duplicate' || state === 'unsupported' || state === 'failed' || state === 'skipped';
}

const noSubscribe = () => () => {};

export function useImportProgress(job: ImportJob | null): ImportProgress | null {
  return useSyncExternalStore(
    job ? (l) => job.subscribe(l) : noSubscribe,
    () => (job ? job.getProgress() : null),
  );
}

/** Background preview rendering's progress, or null when this backend has none. */
export function usePreviewRefresh(refresher: PreviewRefresher | null): PreviewRefreshProgress | null {
  return useSyncExternalStore(
    refresher ? (l) => refresher.subscribe(l) : noSubscribe,
    () => (refresher ? refresher.getProgress() : null),
  );
}

/**
 * What a tile says about its picture (`PreviewTileState`), with why for a
 * failed or waiting one. Whether the picture is behind the version's
 * edits (a paste or a preset from the grid, a new version, a change from
 * another device) is known from the library the moment the edit lands, so
 * the tile is out of date at once; it says it is updating only while its
 * version renders or is next in line. Current where nothing redraws
 * previews (the fake library). Each read is a primitive, so a change in
 * the refresher re-renders only the tiles whose state it changed.
 */
export function usePreviewState(version: Version | undefined): { readonly state: PreviewTileState; readonly reason: string | null } {
  const library = useUi((s) => s.connection?.library ?? null);
  const awaits = useLibrarySelector((view) => version !== undefined && awaitsPreviews(view, version));
  const refresher = library ? library.previews.refresher() : null;
  const versionId = version?.id;
  const subscribe = useCallback((l: () => void) => (refresher ? refresher.subscribe(l) : () => {}), [refresher]);
  const work = useSyncExternalStore(subscribe, () => (refresher && versionId !== undefined ? refresher.stateOf(versionId) : null));
  const reason = useSyncExternalStore(subscribe, () => (refresher && versionId !== undefined ? refresher.reasonOf(versionId) : null));
  const state = refresher === null ? 'current' : previewTileState(awaits, work);
  // A tile on screen asks for its render: it goes ahead of the background's budget (review 2.6).
  const asks = refresher !== null && awaits && work !== 'failed';
  useEffect(() => (asks && refresher && versionId !== undefined ? refresher.want(versionId) : undefined), [asks, refresher, versionId]);
  return { state, reason };
}

/** The All download's progress (Keep originals), or null when it is not running for this library. */
export function useOriginalsDownload(download: OriginalsDownload | null): DownloadProgress | null {
  return useSyncExternalStore(
    download ? (l) => download.subscribe(l) : noSubscribe,
    () => (download ? download.getProgress() : null),
  );
}

export function useExportProgress(job: ExportJob | null): ExportProgress | null {
  return useSyncExternalStore(
    job ? (l) => job.subscribe(l) : noSubscribe,
    () => (job ? job.getProgress() : null),
  );
}

const presetsOf = memoOne((view: LibraryView) => [view.presets], listPresets);

/** Lopsy's edit presets and the user's own. */
export function usePresets(): readonly Preset[] {
  return useLibrarySelector(presetsOf);
}

const exportPresetsOf = memoOne((view: LibraryView) => [view.exportPresets], listExportPresets);

/** Lopsy's export presets and the user's own. */
export function useExportPresets(): readonly ExportPreset[] {
  return useLibrarySelector(exportPresetsOf);
}

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
