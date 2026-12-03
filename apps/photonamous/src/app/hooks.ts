/** React hooks onto the open library. */

import { useDeferredValue, useEffect, useState, useSyncExternalStore } from 'react';
import type { Asset, AssetId, LibrarySession, LibraryView, PreviewRef, SyncStatus, Version } from '@lopsy/photos-core/library/types';
import type { ImportItemState, ImportJob, ImportProgress } from '@lopsy/photos-core/import/types';
import type { ExportJob, ExportProgress } from './backend';
import type { DownloadProgress, OriginalsDownload } from '@lopsy/photos-core/cache/keep-originals';
import { awaitsPreviews, type PreviewRefresher, type PreviewRefreshProgress } from './preview-refresh';
import { getBackend } from './backend-registry';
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
import { lopsyRefusalHere } from './lopsy-handoff';
import { parseItem, versionsByAsset } from '../library/items';
import { primaryItem } from './commands';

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

let savedMemo: { settings: LibraryView['settings']; list: readonly SavedSearch[] } | null = null;

function savedSearchesOf(view: LibraryView): readonly SavedSearch[] {
  if (savedMemo && savedMemo.settings === view.settings) return savedMemo.list;
  savedMemo = { settings: view.settings, list: readSavedSearches(view) };
  return savedMemo.list;
}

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

let facetMemo: { base: readonly Asset[]; versions: LibraryView['versions']; facets: Facets } | null = null;

/** The filter bar's counts over what the collection and text leave, before the facets narrow it. */
export function useFacets(): Facets {
  const { base } = useFindResult();
  return useLibrarySelector((view) => {
    if (facetMemo && facetMemo.base === base && facetMemo.versions === view.versions) return facetMemo.facets;
    facetMemo = { base, versions: view.versions, facets: facetCounts(base, view) };
    return facetMemo.facets;
  });
}

/** The ids the grid shows, in order. */
export function useOrderedIds(): readonly AssetId[] {
  return useFindResult().ids;
}

/** Live versions by asset (`versionsByAsset`), re-rendering only when a version changes. */
export function useVersionsByAsset(): ReadonlyMap<AssetId, readonly Version[]> {
  return useLibrarySelector(versionsByAsset);
}

let pairMemo: { assets: LibraryView['assets']; partners: ReadonlyMap<AssetId, AssetId> } | null = null;

function partnersOf(view: LibraryView): ReadonlyMap<AssetId, AssetId> {
  if (pairMemo && pairMemo.assets === view.assets) return pairMemo.partners;
  pairMemo = { assets: view.assets, partners: pairPartners(view.assets) };
  return pairMemo.partners;
}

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
  const session = useSession();
  const [loaded, setLoaded] = useState<{ key: string; url: string } | null>(null);
  const key = ref ? `${ref.fileId}|${ref.recipeHash}` : null;
  const peeked = ref ? peekPreviewUrl(size, ref) : undefined;
  const { position, load = true, list } = options;

  useEffect(() => {
    if (!ref || !key || peeked || !load) return;
    let live = true;
    const request = requestPreviewUrl(session, size, ref, position ?? null, list);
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
  }, [session, size, key, peeked, load, position, list]);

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
 * Whether the picture a tile shows is behind the version's edits and a new
 * one is on its way: after a paste or a preset from the grid, a new
 * version, a change from another device. It is known from the library
 * itself the moment the edit lands, before the background render has even
 * been queued, so the tile says so at once. False where nothing redraws
 * previews (the fake library), and once a render has failed.
 */
export function useAwaitsPreviews(version: Version | undefined): boolean {
  const session = useUi((s) => s.connection?.session ?? null);
  const awaits = useLibrarySelector((view) => version !== undefined && awaitsPreviews(view, version));
  const refresher = session ? getBackend().getPreviewRefresh(session) : null;
  const failed = useSyncExternalStore(
    refresher ? (l) => refresher.subscribe(l) : noSubscribe,
    () => (refresher && version ? refresher.hasFailed(version.id) : false),
  );
  const shown = refresher !== null && awaits && !failed;
  // A tile on screen asks for its render: it goes ahead of the background's budget (review 2.6).
  const versionId = version?.id;
  useEffect(() => (shown && refresher && versionId !== undefined ? refresher.want(versionId) : undefined), [shown, refresher, versionId]);
  return shown;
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

let presetMemo: { presets: LibraryView['presets']; list: readonly Preset[] } | null = null;

/** Lopsy's edit presets and the user's own. */
export function usePresets(): readonly Preset[] {
  return useLibrarySelector((view) => {
    if (presetMemo && presetMemo.presets === view.presets) return presetMemo.list;
    presetMemo = { presets: view.presets, list: listPresets(view) };
    return presetMemo.list;
  });
}

let exportPresetMemo: { presets: LibraryView['exportPresets']; list: readonly ExportPreset[] } | null = null;

/** Lopsy's export presets and the user's own. */
export function useExportPresets(): readonly ExportPreset[] {
  return useLibrarySelector((view) => {
    if (exportPresetMemo && exportPresetMemo.presets === view.exportPresets) return exportPresetMemo.list;
    exportPresetMemo = { presets: view.exportPresets, list: listExportPresets(view) };
    return exportPresetMemo.list;
  });
}

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
