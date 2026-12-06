/**
 * What each command in the shortcut registry does. Buttons in the UI call
 * the same functions, so a key and a click always behave alike.
 */

import type { AlbumId, AlbumMember, AssetId, ColorLabel, Json, LibraryHistory, LibrarySession, PresetId, Rating, VersionId } from '@lopsy/photos-core/library/types';
import { OPS_PER_WRITE, recipeFields } from '@lopsy/photos-core/library/session';
import type { Library } from './backend';
import { messageOf } from '@lopsy/photos-core/core/message-of';
import { openInLopsy, reportLopsyRefusal } from './lopsy-handoff';
import { isDevelopable } from '../library/develop-source';
import { assetItemId, itemAssets, itemForVersion, itemVersionId, nextVersionName, parseItem, versionsByAsset, type ItemId } from '../library/items';
import type { LibraryCommandId } from '../shortcuts/registry';
import { gridColumnsOf, gridRowsOf, useUi, type ViewMode } from './store';
import { comparePhotos, type CompareSize } from '../library/compare';
import { dismissToast, showErrorToast, showToast } from './toasts';
import { attempt, attemptAsync } from './guard-session';
import { plural } from '../import/import-summary';
import { findPreset } from '@lopsy/photos-core/library/presets';
import { DEFAULT_RECIPE, isDefaultRecipe } from '@lopsy/photos-core/library/recipe';
import { isNewerPipeline } from '@lopsy/photos-core/library/pipeline';
import { asGroupIds, pasteRecipeValues, pickRecipeValues } from '../library/recipe-copy';
import { isMobileNow } from './mobile';
import { SIDECAR_LEAVES_OUT } from '@lopsy/photos-core/xmp/write';
import { SIDECAR_ZIP_ABOVE } from '@lopsy/photos-core/xmp/export';
import { kelvinScaleFor } from '../library/kelvin-scales';
import { EMPTY_SELECTION, focusAt, moveFocus, nextAfterRemoval, orderedSelection, positionOf, selectAll, selectOne, targetIds, type Selection } from '../library/selection';
import { rowMove } from '../library/grid-keys';

function session(): LibrarySession {
  const connection = useUi.getState().connection;
  if (!connection) throw new Error('No library is open');
  return connection.session;
}

function library(): Library {
  const connection = useUi.getState().connection;
  if (!connection) throw new Error('No library is open');
  return connection.library;
}

/**
 * The one tile a one-photo command acts on (Edit, Edit in Lopsy, Copy
 * edits, New version, and whether Edit in Lopsy is available): the tile in
 * focus, else the first selected; null when there is none. In every mode,
 * so with several photos selected each of them names the same photo.
 */
export function primaryItem(selection: Selection): ItemId | null {
  if (selection.focus !== null) return selection.focus;
  for (const id of selection.ids) return id;
  return null;
}

function focusedItem(): ItemId | null {
  return primaryItem(useUi.getState().selection);
}

/** The version and photo of the one tile a one-photo command acts on. */
function primaryVersion(): { assetId: AssetId; versionId: VersionId } | null {
  const id = focusedItem();
  if (id === null) return null;
  const versionId = itemVersionId(id, session().getView());
  return versionId === null ? null : { assetId: parseItem(id).assetId, versionId };
}

// ---- Caps and parts for commands over many photos (D10) ----------------

/** An edit command (Paste, a preset, Reset) takes at most this many photos at a time. */
export const MAX_EDIT_PHOTOS = 5000;
/** And at most this much journal: every device reads all of it. */
export const MAX_EDIT_BYTES = 32 * 1024 * 1024;
/** An edit command on more photos than this asks first. */
export const CONFIRM_EDIT_ABOVE = 200;
/** Versions an edit command writes per task. */
export const EDIT_PART = 250;
/** A mark, keyword or album command on more photos than this runs in parts and says how far it has got. */
export const MARK_PROGRESS_ABOVE = 5000;
/** About what an op costs in the journal besides its fields: its ID, device, clock and step. */
const OP_OVERHEAD_BYTES = 200;

const count = (n: number): string => n.toLocaleString('en-US');

/**
 * Why an edit command may not take `n` photos when each is written as
 * `fields` (recipe values by path): the sentence with the count, or null
 * when it may.
 */
export function editCapProblem(verb: string, n: number, fields: Readonly<Record<string, Json>>): string | null {
  const perPhoto = JSON.stringify(fields).length + OP_OVERHEAD_BYTES;
  const byBytes = Math.max(1, Math.floor(MAX_EDIT_BYTES / perPhoto));
  const limit = Math.min(MAX_EDIT_PHOTOS, byBytes);
  if (n <= limit) return null;
  const large = Object.keys(fields).some((path) => path.startsWith('areas.') || path.startsWith('recipe.areas.')) ? 'these masks' : 'these edits';
  const fewer = limit < MAX_EDIT_PHOTOS ? ` (${count(limit)} with ${large})` : '';
  return `${verb} works on up to ${count(MAX_EDIT_PHOTOS)} photos at a time${fewer}. ${count(n)} are selected.`;
}

/**
 * Runs an edit command over `versionIds` in parts of EDIT_PART, one task
 * each, after the cap and, above CONFIRM_EDIT_ABOVE, a question in a toast
 * whose button goes on. `done` says what was done; nothing is said when
 * the library refused (the guard has said why).
 */
function runEdit(
  verb: string,
  question: string,
  versionIds: readonly VersionId[],
  fields: Readonly<Record<string, Json>>,
  write: (s: LibrarySession, part: readonly VersionId[]) => void,
  done: () => void,
): void {
  const problem = editCapProblem(verb, versionIds.length, fields);
  if (problem !== null) {
    showErrorToast(problem);
    return;
  }
  const s = session();
  const go = () => {
    void attemptAsync(() => s.batch(versionIds, (part) => write(s, part), { size: EDIT_PART })).then((ok) => {
      if (ok) done();
    });
  };
  if (versionIds.length <= CONFIRM_EDIT_ABOVE) go();
  else showToast(question, 12_000, { label: verb, run: go });
}

/**
 * Runs a mark, keyword or album command: at once for up to
 * MARK_PROGRESS_ABOVE photos, else in parts of OPS_PER_WRITE, one task
 * each, with how far it has got in a toast ("Rating 34,000 of 62,000…").
 * One undo step either way. Resolves false when the library refused.
 */
function runMarks<T>(word: string, label: string, ids: readonly T[], write: (s: LibrarySession, part: readonly T[]) => void): Promise<boolean> {
  const s = session();
  if (ids.length <= MARK_PROGRESS_ABOVE) return Promise.resolve(attempt(() => write(s, ids)));
  let toast: number | null = null;
  const say = (done: number) => {
    if (toast !== null) dismissToast(toast);
    toast = showToast(`${word} ${count(done)} of ${count(ids.length)}…`, null);
  };
  say(0);
  return attemptAsync(() => s.batch(ids, (part) => write(s, part), { size: OPS_PER_WRITE, label, onProgress: say })).finally(() => {
    if (toast !== null) dismissToast(toast);
  });
}

/** The tiles a command acts on: in Single, Cull and Compare the one in focus, in the grid the selection. */
export function currentItems(): ItemId[] {
  const { selection, mode } = useUi.getState();
  if (mode !== 'grid' && selection.focus !== null) return [selection.focus];
  return targetIds(selection);
}

/** The photos a command acts on (marks, delete, albums belong to the photo, whichever version is shown). */
export function currentTargets(): AssetId[] {
  return itemAssets(currentItems());
}

/** The versions a command acts on (edit, export, Lopsy, paste): each tile's own version. */
export function currentVersions(): { assetId: AssetId; versionId: VersionId }[] {
  const view = session().getView();
  const out: { assetId: AssetId; versionId: VersionId }[] = [];
  for (const id of currentItems()) {
    const versionId = itemVersionId(id, view);
    if (versionId !== null) out.push({ assetId: parseItem(id).assetId, versionId });
  }
  return out;
}

/** The versions Export takes: in the Edit view the one being edited, whatever is selected under it; else each selected tile's. */
export function exportVersions(): VersionId[] {
  const { editing } = useUi.getState();
  if (editing !== null) return [editing.versionId];
  return currentVersions().map((v) => v.versionId);
}

/**
 * The last delete, while nothing has been done in the library since: ⌘Z
 * undoes it the way the toast's Undo does, bringing back the record and
 * its files together. Deleting is kept out of library history (a library
 * undo would bring back only the record), so this is how ⌘Z reaches it.
 */
let lastDelete: { session: LibrarySession; assetIds: readonly AssetId[]; history: LibraryHistory } | null = null;

/** Called after photos were moved to the trash. */
export function rememberDelete(assetIds: readonly AssetId[]): void {
  const s = session();
  lastDelete = { session: s, assetIds, history: s.libraryHistory() };
}

/** Brings deleted photos back with their files (the delete's Undo). */
export async function undoDelete(assetIds: readonly AssetId[]): Promise<void> {
  const files = library().files;
  if (lastDelete && lastDelete.assetIds === assetIds) lastDelete = null;
  try {
    await files.untrash(assetIds);
    const first = assetIds[0];
    if (first !== undefined) useUi.getState().setSelection(selectOne(assetItemId(first)));
    showToast(`Brought back ${assetIds.length === 1 ? 'the photo' : plural(assetIds.length, 'photo')} from the trash.`, 3000);
  } catch (e) {
    showErrorToast(messageOf(e));
  }
}

/** Library undo and redo (marks, keywords, albums, versions), with what it did said in a toast. */
export function undoLibrary(redo: boolean): void {
  const s = session();
  // Right after a delete, with nothing done since (the history is the same object), ⌘Z undoes the delete.
  const pending = lastDelete;
  if (!redo && pending && pending.session === s && s.libraryHistory() === pending.history) {
    void undoDelete(pending.assetIds);
    return;
  }
  lastDelete = null;
  let label: string | null = null;
  if (!attempt(() => (label = redo ? s.redoLibrary() : s.undoLibrary()))) return;
  if (label === null) showToast(redo ? 'Nothing to redo.' : 'Nothing to undo.', 3000);
  else showToast(`${redo ? 'Redid' : 'Undid'}: ${label}`, 3000);
}

/** Opens the Copy edits dialog for the focused photo. */
function askCopyEdits(): void {
  if (focusedItem() !== null) useUi.getState().openDialog('copy-edits');
}

/** The version Copy edits copies from: the focused tile's. */
export function copySource(): { assetId: AssetId; versionId: VersionId; name: string } | null {
  const id = focusedItem();
  if (id === null) return null;
  const view = session().getView();
  const { assetId } = parseItem(id);
  const versionId = itemVersionId(id, view);
  const asset = view.assets.get(assetId);
  if (!asset || versionId === null) return null;
  return { assetId, versionId, name: asset.fileName };
}

export function copyEdits(chosen: readonly string[]): void {
  const groupIds = asGroupIds(chosen);
  const source = copySource();
  const version = source ? session().getView().versions.get(source.versionId) : undefined;
  if (!source || !version) return;
  const ui = useUi.getState();
  ui.setCopiedEdits({ values: pickRecipeValues(version.recipe, groupIds), groupIds, sourceName: source.name });
  ui.closeDialog();
  showToast(`Copied edits from ${source.name}. Select photos and paste.`);
}

/** Applies an edit preset to every selected tile's version, one history step each. */
export function applyPreset(presetId: PresetId): void {
  const s = session();
  const preset = findPreset(s.getView().presets, presetId);
  const versionIds = currentVersions().map((v) => v.versionId);
  if (!preset || versionIds.length === 0) return;
  runEdit(
    'Apply',
    `Apply “${preset.name}” to ${plural(versionIds.length, 'photo')}?`,
    versionIds,
    preset.values,
    (s, part) => s.applyRecipeValues(part, preset.values, `Preset: ${preset.name}`),
    () => showToast(`Applied “${preset.name}” to ${plural(versionIds.length, 'photo')}.`),
  );
}

/** Every recipe field Reset writes for one version, for the cap. */
const RESET_FIELDS: Readonly<Record<string, Json>> = recipeFields(DEFAULT_RECIPE);

/**
 * Takes every selected tile's version back to the photo as it was shot:
 * every edit off, the crop and rotation too. One history step for each,
 * so the Edit view's History can bring any of them back.
 */
export function resetEdits(): void {
  const s = session();
  const view = s.getView();
  const edited = currentVersions()
    .map((v) => view.versions.get(v.versionId))
    // A version from a newer pipeline is never written here (photos-core pipeline.ts).
    .filter((version) => version !== undefined && !isDefaultRecipe(version.recipe) && !isNewerPipeline(version.recipe));
  if (edited.length === 0) {
    showToast(currentVersions().length === 0 ? 'Select photos to reset first.' : 'Nothing to reset: no edits here.');
    return;
  }
  const versionIds = edited.flatMap((version) => (version ? [version.id] : []));
  runEdit(
    'Reset',
    `Reset ${plural(versionIds.length, 'photo')} to the original?`,
    versionIds,
    RESET_FIELDS,
    (s, part) => {
      for (const id of part) s.setRecipe(id, DEFAULT_RECIPE, 'Reset to original');
    },
    () => showToast(`Reset ${plural(versionIds.length, 'photo')} to the original.`),
  );
}

/** Pastes the copied edits onto every selected tile's version. */
export function pasteEdits(): void {
  const copied = useUi.getState().copiedEdits;
  if (!copied) {
    showToast('Copy edits from a photo first.');
    return;
  }
  const versionIds = currentVersions().map((v) => v.versionId);
  if (versionIds.length === 0) return;
  runEdit(
    'Paste',
    `Paste edits onto ${plural(versionIds.length, 'photo')}?`,
    versionIds,
    copied.values,
    (s, part) => pasteRecipeValues(s, part, copied),
    () => showToast(`Pasted edits onto ${plural(versionIds.length, 'photo')}.`),
  );
}


/** Edit in Lopsy for the focused tile's version (from the click, so the browser lets the tab open). */
export function openFocusedInLopsy(): void {
  const target = primaryVersion();
  if (target !== null) openInLopsy(library(), target.assetId, target.versionId);
}

/** A press of Edit in Lopsy while it is unavailable for the photo the one-photo commands act on: reports the refusal. */
export function reportFocusedLopsyRefusal(): void {
  const target = primaryVersion();
  const asset = target === null ? undefined : session().getView().assets.get(target.assetId);
  if (asset) reportLopsyRefusal(asset);
}

/**
 * Makes the version its photo's selected one, the one the grid, albums and
 * exports of the photo use, and shows it: the photo's own tile, which is
 * that version now, becomes the focus.
 */
export function selectVersion(assetId: AssetId, versionId: VersionId): void {
  const s = session();
  if (s.getView().assets.get(assetId)?.primaryVersionId !== versionId && !attempt(() => s.setPrimaryVersion(assetId, versionId))) return;
  useUi.getState().setSelection(selectOne(assetItemId(assetId)));
}

/**
 * Deletes a version. The shown one can go too, when the photo has another:
 * the next one (else the one before) becomes the shown version first. The
 * last version of a photo is never deleted. Selects what is left.
 */
export function deleteVersionOf(assetId: AssetId, versionId: VersionId): void {
  const s = session();
  const view = s.getView();
  const asset = view.assets.get(assetId);
  const versions = versionsByAsset(view).get(assetId) ?? [];
  if (!asset || versions.length < 2 || !versions.some((v) => v.id === versionId)) return;
  const i = versions.findIndex((v) => v.id === versionId);
  const next = versions[i + 1] ?? versions[i - 1];
  if (!next) return;
  // One undo step: the switch and the delete come back together.
  const deleted = attempt(() =>
    s.libraryStep(`Delete ${versions[i]?.name ?? 'version'}`, () => {
      if (asset.primaryVersionId === versionId) s.setPrimaryVersion(assetId, next.id);
      s.deleteVersion(versionId);
    }),
  );
  if (!deleted) return;
  const ui = useUi.getState();
  const focus = ui.selection.focus;
  if (focus !== null && parseItem(focus).assetId === assetId) {
    const shown = itemVersionId(focus, view);
    const keep = shown !== null && shown !== versionId ? itemForVersion(s.getView(), assetId, shown) : assetItemId(assetId);
    ui.setSelection(selectOne(keep));
  }
}

/** New version: asks for its name (`createNamedVersion` makes it). */
export function newVersion(): void {
  if (focusedItem() !== null) useUi.getState().openDialog('new-version');
}

/** The name New version offers: the first "Version N" the photo does not use. */
export function suggestedVersionName(): string {
  const id = focusedItem();
  if (id === null) return 'Version 2';
  const names = (versionsByAsset(session().getView()).get(parseItem(id).assetId) ?? []).map((v) => v.name);
  return nextVersionName(names);
}

/**
 * Makes the version New version asked for: the focused tile's edits under
 * `name`, as the photo's selected version (one undo step for both), and
 * shows it with the photo's stack open.
 */
export function createNamedVersion(name: string): void {
  const ui = useUi.getState();
  ui.closeDialog();
  const id = focusedItem();
  if (id === null) return;
  const view = session().getView();
  const { assetId } = parseItem(id);
  const from = itemVersionId(id, view);
  const source = from === null ? undefined : view.versions.get(from);
  const s = session();
  let versionId: VersionId | null = null;
  const made = attempt(() => {
    versionId = s.libraryStep('New version', () => {
      const id = s.createVersion(assetId, name.trim() || suggestedVersionName(), source?.recipe);
      s.setPrimaryVersion(assetId, id);
      return id;
    });
  });
  if (!made || versionId === null) return;
  if (!ui.expandedBursts.has(assetId)) ui.toggleBurst(assetId);
  ui.setSelection(selectOne(assetItemId(assetId)));
}

/** The next photo after `id` in display order, or the previous one at the end. */
function neighbour(orderedIds: readonly ItemId[], id: ItemId): ItemId | null {
  const i = orderedIds.indexOf(id);
  if (i < 0) return null;
  return orderedIds[i + 1] ?? orderedIds[i - 1] ?? null;
}

/** After marking in Single/Cull view: move on, so the next photo is up. */
function advance(orderedIds: readonly ItemId[], from: ItemId): void {
  const next = neighbour(orderedIds, from);
  if (next !== null && orderedIds.indexOf(next) > orderedIds.indexOf(from)) useUi.getState().setSelection(selectOne(next));
}

export function setRating(rating: Rating, orderedIds: readonly ItemId[], ids = currentTargets()): void {
  if (ids.length === 0) return;
  const { mode, selection } = useUi.getState();
  void runMarks('Rating', 'Rating', ids, (s, part) => s.setMarks(part, { rating })).then((ok) => {
    if (ok && mode === 'cull' && selection.focus !== null) advance(orderedIds, selection.focus);
  });
}

/** Adds or removes a keyword on the photos. */
export function setKeyword(ids: readonly AssetId[], keyword: string, present: boolean): void {
  if (ids.length === 0) return;
  const label = present ? 'Add keyword' : 'Remove keyword';
  void runMarks(present ? 'Adding the keyword to' : 'Removing the keyword from', label, ids, (s, part) => s.setKeyword(part, keyword, present));
}

/** Adds or removes the tiles in an album: a photo tile is the whole photo, a version tile only that version. One undo step. */
export function setAlbumItems(albumId: AlbumId, ids: readonly ItemId[], present: boolean): void {
  const members: AlbumMember[] = ids.map((id) => parseItem(id));
  if (members.length === 0) return;
  const label = present ? 'Add to album' : 'Remove from album';
  void runMarks(present ? 'Adding to the album' : 'Removing from the album', label, members, (s, part) => s.setAlbumMembers(albumId, part, present));
}

/** Whether photos marked this way leave the list on screen (All photos hides dropped ones; Dropped shows only them). */
function leavesCollection(setAside: boolean): boolean {
  const kind = useUi.getState().collection.kind;
  return setAside ? kind === 'all' || kind === 'date' : kind === 'set-aside';
}

/** After photos leave the grid, the next one is selected (or nothing, when none is left). */
export function selectAfterRemoval(orderedIds: readonly ItemId[], removed: readonly AssetId[]): void {
  const next = nextAfterRemoval(orderedIds, new Set(removed), (id) => parseItem(id).assetId);
  useUi.getState().setSelection(next === null ? EMPTY_SELECTION : selectOne(next));
}

export function toggleSetAside(orderedIds: readonly ItemId[], ids = currentTargets()): void {
  if (ids.length === 0) return;
  const s = session();
  const view = s.getView();
  const before = new Map(ids.map((id) => [id, view.assets.get(id)?.setAside === true]));
  const allAside = [...before.values()].every(Boolean);
  const setAside = !allAside;
  const { mode, selection } = useUi.getState();
  // In Single and Cull view marking moves on, as rating does.
  const next = selection.focus !== null && (mode === 'single' || mode === 'cull') ? neighbour(orderedIds, selection.focus) : null;
  void runMarks(setAside ? 'Dropping' : 'Bringing back', setAside ? 'Drop' : 'Bring back', ids, (_, part) => s.setMarks(part, { setAside })).then((ok) => {
    if (!ok) return;
    if (leavesCollection(setAside)) selectAfterRemoval(orderedIds, ids);
    else if (next !== null) useUi.getState().setSelection(selectOne(next));
    const words = `${ids.length === 1 ? 'Photo' : plural(ids.length, 'photo')} ${setAside ? 'dropped' : 'brought back'}.`;
    showToast(words, 6000, { label: 'Undo', run: () => restoreSetAside(s, before) });
  });
}

/** The set-aside toast's Undo: each photo as it was, and the first one selected again. */
function restoreSetAside(s: LibrarySession, before: ReadonlyMap<AssetId, boolean>): void {
  const was = [...before].filter(([, aside]) => aside).map(([id]) => id);
  const wasNot = [...before].filter(([, aside]) => !aside).map(([id]) => id);
  const restored = attempt(() => {
    if (was.length > 0) s.setMarks(was, { setAside: true });
    if (wasNot.length > 0) s.setMarks(wasNot, { setAside: false });
  });
  if (!restored) return;
  const first = before.keys().next().value;
  if (first !== undefined) useUi.getState().setSelection(selectOne(assetItemId(first)));
}

export function setLabel(label: ColorLabel | null, orderedIds: readonly ItemId[], ids = currentTargets()): void {
  if (ids.length === 0) return;
  const { mode, selection } = useUi.getState();
  void runMarks('Labelling', 'Label', ids, (s, part) => s.setMarks(part, { label })).then((ok) => {
    if (ok && mode === 'cull' && selection.focus !== null) advance(orderedIds, selection.focus);
  });
}

/** Sets the label, or removes it when every target already has it. */
export function toggleLabel(label: ColorLabel, orderedIds: readonly ItemId[], ids = currentTargets()): void {
  if (ids.length === 0) return;
  const view = session().getView();
  const all = ids.every((id) => view.assets.get(id)?.label === label);
  setLabel(all ? null : label, orderedIds, ids);
}

/**
 * Edit (Enter, Single view's and the tile menu's Edit): the focused tile's
 * version in the Edit view. A Lopsy document opens in Lopsy instead, which
 * edits it; the Edit view cannot. Call it from the click or key press, so
 * the browser lets Lopsy's tab open.
 */
export function openEdit(): void {
  const id = focusedItem();
  if (id === null) return;
  const s = session();
  const view = s.getView();
  const { assetId } = parseItem(id);
  const asset = view.assets.get(assetId);
  const versionId = itemVersionId(id, view);
  if (!asset || versionId === null) return;
  // A Lopsy document is edited on its flattened render; one saved without a render can only open in Lopsy.
  if (!isDevelopable(asset)) return openInLopsy(library(), assetId);
  useUi.getState().setEditing({ assetId, versionId });
}

/** Edit from a tile's own button: the tile is selected as a click selects it, then opened. */
export function editItem(id: ItemId): void {
  useUi.getState().setSelection(selectOne(id));
  openEdit();
}

function enterMode(mode: ViewMode, orderedIds: readonly ItemId[]): void {
  const ui = useUi.getState();
  if (ui.selection.focus === null) {
    const first = orderedSelection(ui.selection, orderedIds)[0] ?? orderedIds[0];
    if (first === undefined) return;
    ui.setSelection(selectOne(first));
  }
  ui.setMode(mode);
}

export function openCull(orderedIds: readonly ItemId[]): void {
  enterMode('cull', orderedIds);
  if (useUi.getState().mode === 'cull' && document.fullscreenElement === null) {
    document.documentElement.requestFullscreen?.().catch(() => {
      // Full screen was refused; Cull mode still fills the window.
    });
  }
}

export function openSingle(orderedIds: readonly ItemId[]): void {
  enterMode('single', orderedIds);
}

/**
 * Photos side by side: two up, or four up. Without a size it is two up
 * for up to two selected photos and four up for more. The view shows the
 * selected photos and, when fewer are selected than it holds, the ones
 * that follow them in the grid (`comparePhotos`); those join the
 * selection, so what is on show is what is selected.
 */
export function openCompare(orderedIds: readonly ItemId[], size?: CompareSize): void {
  const ui = useUi.getState();
  const selected = orderedSelection(ui.selection, orderedIds);
  const wanted = size ?? (selected.length > 2 ? 4 : 2);
  const shown = comparePhotos(selected, ui.selection.focus, orderedIds, wanted);
  if (shown.length < 2) return;
  const ids = selected.length >= shown.length ? ui.selection.ids : new Set([...ui.selection.ids, ...shown]);
  // The keys act on the focused photo, so it must be one of those shown.
  const focus = ui.selection.focus !== null && shown.includes(ui.selection.focus) ? ui.selection.focus : (shown[0] ?? null);
  ui.setSelection({ ...ui.selection, ids, focus });
  ui.setCompareSize(wanted);
  ui.setMode('compare');
}

/** From four up to two: the two photos picked there become the ones selected and shown. */
export function compareTwo(picked: readonly ItemId[]): void {
  const [first, second] = picked;
  if (first === undefined || second === undefined) return;
  const ui = useUi.getState();
  ui.setSelection({ ids: new Set([first, second]), anchor: first, focus: first });
  ui.setCompareSize(2);
  ui.setMode('compare');
}

export function backOut(): void {
  const ui = useUi.getState();
  if (ui.dialog !== null) return ui.closeDialog();
  if (ui.popover !== null) return ui.setPopover(null);
  if (ui.mode !== 'grid') {
    if (ui.mode === 'cull' && document.fullscreenElement !== null) void document.exitFullscreen().catch(() => {});
    return ui.setMode('grid');
  }
  ui.setSelection(EMPTY_SELECTION);
}

export function askDeleteTargets(): void {
  useUi.getState().askDelete(currentTargets());
}

/** What a sidecar download says when it is done: how many, and what other editors do not get. */
export function sidecarsMessage(saved: number, failed: number): string {
  const what = saved === 1 ? 'Saved the XMP sidecar' : `Saved ${count(saved)} XMP sidecars${saved > SIDECAR_ZIP_ABOVE ? ' in one zip' : ''}`;
  const missed = failed > 0 ? ` ${plural(failed, 'photo')} could not be written.` : '';
  return `${what}.${missed} ${SIDECAR_LEAVES_OUT}`;
}

/**
 * Saves the photos' XMP sidecars as downloads, for other software (each
 * photo's shown version, its marks and keywords), then says what other
 * editors leave out. A RAW photo opened on this page writes its white
 * balance in Kelvin (library/kelvin-scales.ts); another, As Shot.
 */
export async function saveSidecars(ids: readonly AssetId[] = currentTargets()): Promise<void> {
  if (ids.length === 0) return;
  try {
    const { saved, failed } = await library().exports.sidecars(ids, { kelvinScaleFor });
    if (saved === 0) showErrorToast(`The XMP sidecars could not be written. ${failed > 0 ? `${plural(failed, 'photo')} failed.` : ''}`.trim());
    else showToast(sidecarsMessage(saved, failed), 12_000);
  } catch (e) {
    showErrorToast(`The XMP sidecars could not be written: ${messageOf(e)}`);
  }
}

const RATINGS: Readonly<Record<Extract<LibraryCommandId, `rate-${string}`>, Rating>> = { 'rate-0': 0, 'rate-1': 1, 'rate-2': 2, 'rate-3': 3, 'rate-4': 4, 'rate-5': 5 };
const LABELS: Readonly<Record<Extract<LibraryCommandId, `label-${string}`>, ColorLabel>> = {
  'label-red': 'red',
  'label-yellow': 'yellow',
  'label-green': 'green',
  'label-blue': 'blue',
  'label-purple': 'purple',
};

export function runCommand(id: LibraryCommandId, orderedIds: readonly ItemId[]): void {
  const ui = useUi.getState();
  switch (id) {
    case 'rate-0':
    case 'rate-1':
    case 'rate-2':
    case 'rate-3':
    case 'rate-4':
    case 'rate-5':
      return setRating(RATINGS[id], orderedIds);
    case 'label-red':
    case 'label-yellow':
    case 'label-green':
    case 'label-blue':
    case 'label-purple':
      return toggleLabel(LABELS[id], orderedIds);
    case 'set-aside':
      return toggleSetAside(orderedIds);
    case 'move-left':
    case 'move-right':
    case 'move-up':
    case 'move-down':
    case 'extend-left':
    case 'extend-right': {
      const isRowMove = ui.mode === 'grid' && (id === 'move-up' || id === 'move-down');
      const at = isRowMove && ui.selection.focus !== null ? positionOf(orderedIds, ui.selection.focus) : -1;
      // A row up or down, across the grid's sections (grid-keys.ts); with no photo focused, as before sections.
      if (at >= 0) return ui.setSelection(focusAt(ui.selection, orderedIds, rowMove(gridRowsOf(ui, orderedIds.length), at, id === 'move-up' ? -1 : 1), 'select'));
      const step = isRowMove ? gridColumnsOf(ui) : 1;
      const delta = id === 'move-left' || id === 'move-up' || id === 'extend-left' ? -step : step;
      return ui.setSelection(moveFocus(ui.selection, orderedIds, delta, id.startsWith('extend')));
    }
    case 'open-edit':
      return openEdit();
    case 'open-single':
      return ui.mode === 'single' ? ui.setMode('grid') : enterMode('single', orderedIds);
    case 'open-compare':
      return openCompare(orderedIds);
    case 'open-cull':
      return openCull(orderedIds);
    case 'back':
      return backOut();
    case 'toggle-info':
      // On a phone the details are a drawer, closed until asked for.
      if (isMobileNow()) return ui.setMobilePanel(ui.mobilePanel === 'details' ? null : 'details');
      return ui.toggleInfo();
    case 'select-all':
      return ui.setSelection(selectAll(orderedIds, ui.selection.focus));
    case 'select-none':
      return ui.setSelection(EMPTY_SELECTION);
    case 'delete':
      return askDeleteTargets();
    case 'undo-library':
      return undoLibrary(false);
    case 'redo-library':
      return undoLibrary(true);
    case 'copy-edits':
      return askCopyEdits();
    case 'paste-edits':
      return pasteEdits();
    case 'save-sidecars':
      return void saveSidecars();
    case 'help':
      // A phone has no shortcut list (its header has no button for one).
      if (isMobileNow()) return;
      return ui.setPopover(ui.popover === 'help' ? null : 'help');
    default: {
      // A new command that is not handled here fails to compile.
      const unhandled: never = id;
      return unhandled;
    }
  }
}
