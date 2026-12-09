/**
 * UI state of the app: which library is open, what the grid shows, the
 * selection, the current view and which dialog is up. The library's own
 * data is not here; it is read from the LibrarySession (hooks.ts).
 */

import { create } from 'zustand';
import type { AssetId, VersionId } from '@lopsy/photos-core/library/types';
import type { ImportJob } from '@lopsy/photos-core/import/types';
import type { InterruptedImport } from '@lopsy/photos-core/import/interrupted';
import type { Connection, ExportDestinationChoice, ExportJob, StorageChoice } from './backend';
import { EMPTY_SELECTION, type Selection } from '../library/selection';
import { gridColumns, type SectionSpan } from '../library/grid-window';
import type { GridRows } from '../library/grid-keys';
import type { Collection, SortOrder } from '../library/asset-query';
import { NO_FACETS, type FacetFilter } from '../library/finding';
import type { GroupBy, GroupsAs } from '../library/grouping';
import type { CopiedEdits } from '../library/recipe-copy';

import type { CompareSize } from '../library/compare';
import type { OwnPhotosFrom } from './playground/playground-events';

/** `cull` is the view users know as Full screen: one photo filling the screen, where marking moves on. */
export type ViewMode = 'grid' | 'single' | 'compare' | 'cull';
/**
 * The drawers a phone's library has in place of its side columns: the list
 * of places, and the details. And the drawer of Filter, Group and Order,
 * open on one of its tabs (`GalleryTab`).
 */
export type MobilePanel = 'places' | 'details' | GalleryTab | null;
/** The tabs of the phone's Filter, Group and Order drawer. */
export type GalleryTab = 'filter' | 'group' | 'order';
/** A dialog that covers the app, with what it was opened for. One at a time. */
export type Dialog =
  | { readonly kind: 'import'; readonly files: readonly File[] }
  | { readonly kind: 'delete'; readonly ids: readonly AssetId[] }
  | { readonly kind: 'export' }
  | { readonly kind: 'settings' }
  | { readonly kind: 'copy-edits' }
  | { readonly kind: 'new-version' }
  /** The playground's "Use your own photos": importing needs Google Drive (components/OwnPhotosDialog). */
  | { readonly kind: 'own-photos'; readonly from: OwnPhotosFrom }
  /** The playground's Start over, to confirm. */
  | { readonly kind: 'start-over' }
  /** The playground's welcome, the first time this browser opens it (app/playground/welcome.ts). */
  | { readonly kind: 'welcome' };
export type DialogKind = Dialog['kind'];
/** The dialogs opened with nothing but their name. */
export type PlainDialogKind = Exclude<DialogKind, 'import' | 'delete' | 'own-photos'>;
/** A popover beside the work, not covering it: the shortcut list or the saving panel. A dialog closes it. */
export type PopoverName = 'help' | 'sync';

/** What an export was asked to do, kept with it for the sentence that says what it did, wherever that is shown. */
export interface ExportAsked {
  readonly destination: ExportDestinationChoice;
  /** The folder's (and zip's) name under Exports. */
  readonly name: string;
  /** The zip's file name when it downloads as one; null otherwise. */
  readonly zipName: string | null;
}

export interface EditTarget {
  readonly assetId: AssetId;
  readonly versionId: VersionId;
}

export interface UiState {
  readonly connection: Connection | null;
  readonly connecting: StorageChoice | null;
  readonly connectError: string | null;

  readonly collection: Collection;
  readonly sort: SortOrder;
  readonly text: string;
  readonly facets: FacetFilter;
  readonly groupBursts: boolean;
  /** What the grid's tiles are grouped by (library/grouping.ts); 'none' until chosen. In memory, as the sort is: a new library starts with none. */
  readonly groupBy: GroupBy;
  /** How a wide window shows groups: sections of one grid, or a tab per group. Kept for a new library, as the tile size is; a phone ignores it (always sections). */
  readonly groupsAs: GroupsAs;
  /**
   * The tab on show while groups are tabs: a group's key (`ItemGroup.key`),
   * or null for All. It may name a group the photos no longer have (a
   * filter took them away): what the grid shows then falls back to All
   * (`gridShown`), and the tab is back if the group comes back. Reset to All
   * by a new grouping, a new Groups as, a new collection and a new library.
   */
  readonly groupTab: string | null;
  /** Burst covers shown open. */
  readonly expandedBursts: ReadonlySet<AssetId>;
  readonly thumbSize: number;
  readonly selection: Selection;
  readonly mode: ViewMode;
  /** How many photos the side-by-side view holds: two up, or four up. */
  readonly compareSize: CompareSize;
  readonly infoOpen: boolean;
  /** The drawer open over the library on a phone (app/mobile.ts); closed until asked for. Wider windows ignore it. */
  readonly mobilePanel: MobilePanel;
  readonly dialog: Dialog | null;
  readonly popover: PopoverName | null;
  readonly editing: EditTarget | null;
  /** What the Edit view's status bar shows: the photo's size and the size it is edited at; null while nothing is loaded. */
  readonly editSizes: EditSizes | null;
  /** The grid's inner width, as measured when it resizes (0 until then): its columns, for the up and down arrows, follow from it (gridColumnsOf). */
  readonly gridWidth: number;
  /** The sections the grid draws its tiles in, as it draws them (empty when ungrouped, or one tab is on show): the up and down arrows cross them row by row (gridRowsOf). */
  readonly gridSections: readonly SectionSpan[];

  readonly importJob: ImportJob | null;
  /** What a reload left of imports, files to choose again (backend getInterruptedImport); null when nothing is missing. */
  readonly interruptedImport: InterruptedImport | null;
  readonly exportJob: ExportJob | null;
  /** What `exportJob` was asked to do; null without one. */
  readonly exportAsked: ExportAsked | null;
  /**
   * Whether the person has seen how `exportJob` ended: the Export dialog
   * showed it, or the status bar's note of it was dismissed or timed out.
   * Until then the status bar shows it, and the dialog opens on it.
   */
  readonly exportOutcomeSeen: boolean;
  /** Edits copied for pasting onto other photos. */
  readonly copiedEdits: CopiedEdits | null;

  setConnecting(kind: StorageChoice | null, error?: string | null): void;
  setConnection(connection: Connection | null): void;
  setCollection(collection: Collection): void;
  setSort(sort: SortOrder): void;
  setText(text: string): void;
  setFacets(facets: FacetFilter): void;
  setGroupBursts(on: boolean): void;
  /** Groups the grid by this; the tab goes back to All. */
  setGroupBy(groupBy: GroupBy): void;
  /** Shows groups as sections or tabs; the tab goes back to All. */
  setGroupsAs(groupsAs: GroupsAs): void;
  /** The tab to show: a group's key, or null for All. */
  setGroupTab(key: string | null): void;
  toggleBurst(coverId: AssetId): void;
  setThumbSize(size: number): void;
  setSelection(selection: Selection): void;
  setMode(mode: ViewMode): void;
  setCompareSize(size: CompareSize): void;
  toggleInfo(): void;
  setMobilePanel(panel: MobilePanel): void;
  openDialog(kind: PlainDialogKind): void;
  closeDialog(): void;
  /** The import sheet for these files (none: nothing opens); in the playground, "Use your own photos". */
  askImport(files: readonly File[]): void;
  /** The playground's "Use your own photos", saying what opened it. */
  askOwnPhotos(from: OwnPhotosFrom): void;
  /** The delete confirmation for these photos (none: nothing opens). */
  askDelete(ids: readonly AssetId[]): void;
  setPopover(popover: PopoverName | null): void;
  setEditing(target: EditTarget | null): void;
  setEditSizes(sizes: EditSizes | null): void;
  setGridWidth(width: number): void;
  setGridSections(sections: readonly SectionSpan[]): void;
  setImportJob(job: ImportJob | null): void;
  setInterruptedImport(interrupted: InterruptedImport | null): void;
  /** A new export (with what it was asked to do), or none; its outcome is not seen yet. */
  setExportJob(job: ExportJob | null, asked?: ExportAsked | null): void;
  markExportOutcomeSeen(): void;
  setCopiedEdits(copied: CopiedEdits | null): void;
}

/** Pixel sizes, width by height. */
export interface EditSizes {
  /** The photo as a full-size export makes it: framed and cropped, at full resolution. */
  readonly photo: { readonly width: number; readonly height: number };
  /** The working image the Edit view edits, the same frame at the working size. */
  readonly working: { readonly width: number; readonly height: number };
}

export const THUMB_SIZE = { min: 96, max: 360, initial: 180 } as const;

/** Whether `connection` is the playground's (app/playground): its photos are the site's, and nothing is imported into it. */
export function isPlaygroundConnection(connection: Connection | null): boolean {
  return connection?.session.adapter.kind === 'playground';
}

export const useUi = create<UiState>()((set, get) => ({
  connection: null,
  connecting: null,
  connectError: null,
  collection: { kind: 'all' },
  sort: { key: 'captured', descending: true },
  text: '',
  facets: NO_FACETS,
  groupBursts: false,
  groupBy: 'none',
  groupsAs: 'sections',
  groupTab: null,
  expandedBursts: new Set<AssetId>(),
  thumbSize: THUMB_SIZE.initial,
  selection: EMPTY_SELECTION,
  mode: 'grid',
  compareSize: 2,
  infoOpen: true,
  mobilePanel: null,
  dialog: null,
  popover: null,
  editing: null,
  editSizes: null,
  gridWidth: 0,
  gridSections: [],
  importJob: null,
  interruptedImport: null,
  exportJob: null,
  exportAsked: null,
  exportOutcomeSeen: false,
  copiedEdits: null,

  setConnecting: (kind, error = null) => set({ connecting: kind, connectError: error }),
  // A new library starts clean: what was found, sorted, opened, copied or
  // marked for deletion belongs to the library it was done in. What stays is
  // how this device likes to look at photos: tile size, burst grouping, the
  // details column, the side-by-side size and Groups as. The grouping goes
  // with the sort: both are how this library's photos were being looked at.
  setConnection: (connection) =>
    set({
      connection,
      connecting: null,
      connectError: null,
      selection: EMPTY_SELECTION,
      collection: { kind: 'all' },
      sort: { key: 'captured', descending: true },
      text: '',
      facets: NO_FACETS,
      groupBy: 'none',
      groupTab: null,
      expandedBursts: new Set<AssetId>(),
      copiedEdits: null,
      mobilePanel: null,
      mode: 'grid',
      dialog: null,
      popover: null,
      editing: null,
      editSizes: null,
      importJob: null,
      interruptedImport: null,
      exportJob: null,
      exportAsked: null,
      exportOutcomeSeen: false,
    }),
  setCollection: (collection) =>
    set({ collection, selection: EMPTY_SELECTION, mode: 'grid', facets: NO_FACETS, groupTab: null, mobilePanel: null }),
  setSort: (sort) => set({ sort }),
  setText: (text) => set({ text }),
  setFacets: (facets) => set({ facets }),
  setGroupBursts: (groupBursts) => set({ groupBursts, expandedBursts: new Set() }),
  setGroupBy: (groupBy) => set({ groupBy, groupTab: null }),
  setGroupsAs: (groupsAs) => set({ groupsAs, groupTab: null }),
  setGroupTab: (groupTab) => set({ groupTab }),
  toggleBurst: (coverId) =>
    set((s) => {
      const next = new Set(s.expandedBursts);
      if (next.has(coverId)) next.delete(coverId);
      else next.add(coverId);
      return { expandedBursts: next };
    }),
  setThumbSize: (thumbSize) => set({ thumbSize }),
  setSelection: (selection) => set({ selection }),
  setMode: (mode) => set({ mode }),
  setCompareSize: (compareSize) => set({ compareSize }),
  toggleInfo: () => set((s) => ({ infoOpen: !s.infoOpen })),
  setMobilePanel: (mobilePanel) => set({ mobilePanel }),
  openDialog: (kind) => set({ dialog: { kind }, popover: null }),
  closeDialog: () => set({ dialog: null }),
  askImport: (files) => {
    if (files.length === 0) return;
    // The playground imports nothing: photos dropped on it, or chosen, get the way to use your own.
    if (isPlaygroundConnection(get().connection)) return get().askOwnPhotos('drop');
    set({ dialog: { kind: 'import', files }, popover: null });
  },
  // The welcome comes first: the two never stack.
  askOwnPhotos: (from) => set(get().dialog?.kind === 'welcome' ? {} : { dialog: { kind: 'own-photos', from }, popover: null }),
  askDelete: (ids) => set(ids.length > 0 ? { dialog: { kind: 'delete', ids }, popover: null } : {}),
  setPopover: (popover) => set({ popover }),
  setEditSizes: (editSizes) => set({ editSizes }),
  setEditing: (editing) => set(editing ? { editing, mobilePanel: null } : { editing, editSizes: null }),
  setGridWidth: (gridWidth) => set({ gridWidth }),
  setGridSections: (gridSections) => set({ gridSections }),
  setImportJob: (importJob) => set({ importJob }),
  setInterruptedImport: (interruptedImport) => set({ interruptedImport }),
  setExportJob: (exportJob, asked = null) => set({ exportJob, exportAsked: exportJob ? asked : null, exportOutcomeSeen: false }),
  markExportOutcomeSeen: () => set((s) => (s.exportOutcomeSeen ? {} : { exportOutcomeSeen: true })),
  setCopiedEdits: (copiedEdits) => set({ copiedEdits }),
}));

/** The columns the grid shows: as many tiles of the chosen size as fit its width. */
export function gridColumnsOf(ui: Pick<UiState, 'gridWidth' | 'thumbSize'>): number {
  return gridColumns(ui.gridWidth, ui.thumbSize);
}

/** How the grid's `count` tiles fall into rows, for the up and down arrows (grid-keys.ts `rowMove`). */
export function gridRowsOf(ui: Pick<UiState, 'gridWidth' | 'thumbSize' | 'gridSections'>, count: number): GridRows {
  return { count, columns: gridColumnsOf(ui), sections: ui.gridSections };
}
