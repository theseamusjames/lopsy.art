/**
 * Typed views over the merge store. Every value is narrowed with a default,
 * because a field may come from another device or a newer app. An entity
 * shows only once its creating fields have arrived (an asset needs its
 * file, a version its asset, an album its name).
 */

import { RECIPE_PREFIX, type EntityRecord, type MergeStore, type ChangedEntity } from './merge-store';
import { OverlayMap } from './overlay-map';
import { exportSettingsFromJson } from '../export/settings';
import { BUILT_IN_EXPORT_PRESETS, BUILT_IN_PREFIX, BUILT_IN_PRESETS } from './presets';
import { isRecipeGroupId, pipelineFrom, recipeFromPaths, sanitizeRecipeValues, type Recipe } from './recipe';
import type {
  Album,
  AlbumId,
  AlbumMember,
  Asset,
  AssetId,
  CameraInfo,
  ColorLabel,
  ExportPreset,
  ExportPresetId,
  ExposureInfo,
  GpsInfo,
  Json,
  LibraryView,
  OriginalStatus,
  Preset,
  PresetId,
  PreviewRef,
  Rating,
  Version,
  VersionId,
} from './types';
import { COLOR_LABELS } from './types';
import { isImageFormat } from './formats';
import { isRecord } from '../core/json';
import { readId, type Id } from '../core/id';
import type { FileId } from '../storage/types';

const LABELS: ReadonlySet<string> = new Set<ColorLabel>(COLOR_LABELS);

function field(record: EntityRecord, path: string): Json | undefined {
  return record.fields.value(path);
}

function str(value: Json | undefined, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function strOrNull(value: Json | undefined): string | null {
  return typeof value === 'string' ? value : null;
}

/** An id kept in a field, as it was written; null when the field holds none. */
function idOrNull<I extends Id<string>>(value: Json | undefined): I | null {
  return typeof value === 'string' ? readId<I>(value) : null;
}

function numOrNull(value: Json | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function members(record: EntityRecord, set: string): string[] {
  const out: string[] = [];
  for (const [member, r] of record.sets.get(set) ?? []) if (r.present) out.push(member);
  return out.sort();
}

/** Whether `value` has exactly these keys, so the stored object can be the view's own (loads share them). */
function hasKeys(value: Readonly<Record<string, unknown>>, count: number): boolean {
  let n = 0;
  for (const key in value) if (Object.prototype.hasOwnProperty.call(value, key)) n += 1;
  return n === count;
}

function camera(value: Json | undefined): CameraInfo | null {
  if (!isRecord(value) || typeof value.make !== 'string' || typeof value.model !== 'string') return null;
  return hasKeys(value, 2) ? (value as unknown as CameraInfo) : { make: value.make, model: value.model };
}

function exposure(value: Json | undefined): ExposureInfo | null {
  if (!isRecord(value)) return null;
  const v = value as Readonly<Record<string, Json>>;
  const out: ExposureInfo = {
    iso: numOrNull(v.iso),
    shutter: strOrNull(v.shutter),
    aperture: numOrNull(v.aperture),
    focalLength: numOrNull(v.focalLength),
  };
  const same = out.iso === v.iso && out.shutter === v.shutter && out.aperture === v.aperture && out.focalLength === v.focalLength;
  return same && hasKeys(v, 4) ? (value as unknown as ExposureInfo) : out;
}

function gps(value: Json | undefined): GpsInfo | null {
  if (!isRecord(value)) return null;
  const v = value as Readonly<Record<string, Json>>;
  const lat = numOrNull(v.lat);
  const lon = numOrNull(v.lon);
  if (lat === null || lon === null) return null;
  return { lat, lon, alt: numOrNull(v.alt) };
}

function source(value: Json | undefined): Asset['source'] {
  if (!isRecord(value)) return null;
  const { assetId, versionId, recipeHash } = value;
  if (typeof assetId !== 'string' || typeof versionId !== 'string' || typeof recipeHash !== 'string') return null;
  return { assetId: readId<AssetId>(assetId), versionId: readId<VersionId>(versionId), recipeHash };
}

function preview(value: Json | undefined): PreviewRef | null {
  if (!isRecord(value)) return null;
  const { fileId, recipeHash, width, height, pipeline } = value;
  if (typeof fileId !== 'string' || typeof recipeHash !== 'string') return null;
  if (typeof width !== 'number' || typeof height !== 'number') return null;
  // A reference stored before previews recorded their pipeline was rendered by the first one.
  return { fileId: readId<FileId>(fileId), recipeHash, pipeline: pipelineFrom(pipeline), width, height };
}

function rating(value: Json | undefined): Rating {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5 ? value : 0;
}

/**
 * The asset, or null when it is not one this build can honestly show: no
 * file, no checksum (the originals cache and repair key on it), no primary
 * version, or a kind or format it does not know (written by a newer app;
 * guessing would decode a newer format as a JPEG). Such a record stays in
 * the store, untouched, and shows once the app is updated or the rest of
 * it arrives. Only a document has a source and a render.
 */
export function assetFromRecord(id: AssetId, record: EntityRecord): Asset | null {
  const fileId = field(record, 'fileId');
  if (typeof fileId !== 'string') return null;
  const kind = field(record, 'kind');
  if (kind !== 'original' && kind !== 'document') return null;
  const format = field(record, 'format');
  if (!isImageFormat(format)) return null;
  const primaryVersionId = field(record, 'primaryVersionId');
  if (typeof primaryVersionId !== 'string' || primaryVersionId === '') return null;
  const sha256 = field(record, 'sha256');
  if (typeof sha256 !== 'string' || sha256 === '') return null;
  const label = field(record, 'label');
  const orientation = field(record, 'orientation');
  const rest = {
    id,
    fileId: readId<FileId>(fileId),
    sha256,
    fileName: str(field(record, 'fileName'), ''),
    byteSize: numOrNull(field(record, 'byteSize')) ?? 0,
    format,
    mimeType: str(field(record, 'mimeType'), 'application/octet-stream'),
    capturedAt: strOrNull(field(record, 'capturedAt')),
    importedAt: str(field(record, 'importedAt'), ''),
    importId: str(field(record, 'importId'), ''),
    width: numOrNull(field(record, 'width')),
    height: numOrNull(field(record, 'height')),
    orientation:
      typeof orientation === 'number' && Number.isInteger(orientation) && orientation >= 1 && orientation <= 8
        ? orientation
        : 1,
    camera: camera(field(record, 'camera')),
    lens: strOrNull(field(record, 'lens')),
    exposure: exposure(field(record, 'exposure')),
    gps: gps(field(record, 'gps')),
    pairedWith: idOrNull<AssetId>(field(record, 'pairedWith')),
    rating: rating(field(record, 'rating')),
    label: typeof label === 'string' && LABELS.has(label) ? (label as ColorLabel) : null,
    setAside: field(record, 'setAside') === true,
    title: str(field(record, 'title'), ''),
    caption: str(field(record, 'caption'), ''),
    keywords: members(record, 'keywords'),
    primaryVersionId: readId<VersionId>(primaryVersionId),
    deleted: field(record, 'deleted') === true,
    originalStatus: originalStatus(field(record, 'originalStatus')),
  };
  return kind === 'original'
    ? { ...rest, kind, source: null, renderFileId: null }
    : { ...rest, kind, source: source(field(record, 'source')), renderFileId: idOrNull<FileId>(field(record, 'renderFileId')) };
}

function originalStatus(value: Json | undefined): OriginalStatus {
  return value === 'missing' || value === 'trashed' || value === 'changed' ? value : 'ok';
}

export function recipePathsOf(record: EntityRecord): Record<string, Json> {
  const paths: Record<string, Json> = {};
  record.fields.forEachValue((value, path) => {
    if (path.startsWith(RECIPE_PREFIX)) paths[path.slice(RECIPE_PREFIX.length)] = value;
  });
  return paths;
}

/** Recipes of a few leaves (a new version: its pipeline alone), shared by every version that has the same ones. */
const sharedRecipes = new Map<string, Recipe>();
const SHARED_RECIPE_LEAVES = 4;
const SHARED_RECIPES_MAX = 256;

/**
 * The version's recipe. A full recipe is some 2 KB of objects, and most
 * versions of a large library are unedited, so those with the same few
 * leaves share one object (recipes are never changed in place).
 */
function recipeOf(record: EntityRecord): Recipe {
  const paths = recipePathsOf(record);
  const keys = Object.keys(paths);
  if (keys.length > SHARED_RECIPE_LEAVES) return recipeFromPaths(paths);
  keys.sort();
  const key = JSON.stringify(keys.map((k) => [k, paths[k]]));
  let recipe = sharedRecipes.get(key);
  if (!recipe) {
    if (sharedRecipes.size >= SHARED_RECIPES_MAX) sharedRecipes.clear();
    recipe = recipeFromPaths(paths);
    sharedRecipes.set(key, recipe);
  }
  return recipe;
}

export function versionFromRecord(id: VersionId, record: EntityRecord): Version | null {
  const assetId = field(record, 'assetId');
  if (typeof assetId !== 'string') return null;
  return {
    id,
    assetId: readId<AssetId>(assetId),
    name: str(field(record, 'name'), ''),
    recipe: recipeOf(record),
    createdAt: str(field(record, 'createdAt'), ''),
    ...(typeof field(record, 'editedAt') === 'string' ? { editedAt: field(record, 'editedAt') as string } : {}),
    thumb: preview(field(record, 'thumb')),
    screen: preview(field(record, 'screen')),
    deleted: field(record, 'deleted') === true,
  };
}

export function albumFromRecord(id: AlbumId, record: EntityRecord): Album | null {
  const name = field(record, 'name');
  if (typeof name !== 'string') return null;
  const assetIds = members(record, 'assets').map((member) => readId<AssetId>(member));
  const versionMembers: AlbumMember[] = [];
  for (const member of members(record, 'versions')) {
    const [assetId, versionId, extra] = member.split('/');
    if (assetId && versionId && extra === undefined) versionMembers.push({ assetId: readId<AssetId>(assetId), versionId: readId<VersionId>(versionId) });
  }
  return {
    id,
    name,
    assetIds,
    members: [...assetIds.map((assetId) => ({ assetId, versionId: null })), ...versionMembers],
    deleted: field(record, 'deleted') === true,
  };
}

/** A setting's value; undefined when it has none. */
export function settingFromRecord(record: EntityRecord): Json | undefined {
  return field(record, 'value');
}

interface MapsView {
  readonly assets: OverlayMap<AssetId, Asset>;
  readonly versions: OverlayMap<VersionId, Version>;
  readonly albums: OverlayMap<AlbumId, Album>;
  readonly settings: OverlayMap<string, Json>;
  readonly presets: OverlayMap<PresetId, Preset>;
  readonly exportPresets: OverlayMap<ExportPresetId, ExportPreset>;
}

function emptyView(): MapsView {
  return {
    assets: OverlayMap.empty(),
    versions: OverlayMap.empty(),
    albums: OverlayMap.empty(),
    settings: OverlayMap.empty(),
    presets: OverlayMap.empty(),
    exportPresets: OverlayMap.empty(),
  };
}

/**
 * A record under a starter's ID says what the user did with it: renamed
 * it, or deleted it. Nothing else in the record is read, so what the
 * starter does stays what the code says. A record under a `builtin:` ID
 * that is no starter is ignored.
 */
function starterFromRecord<T extends { readonly id: string; readonly name: string; readonly deleted: boolean }>(
  starters: readonly T[],
  id: string,
  record: EntityRecord,
): T | null {
  const starter = starters.find((p) => p.id === id);
  if (!starter) return null;
  const name = field(record, 'name');
  return { ...starter, name: typeof name === 'string' && name.trim() !== '' ? name : starter.name, deleted: field(record, 'deleted') === true };
}

export function presetFromRecord(id: PresetId, record: EntityRecord): Preset | null {
  if (id.startsWith(BUILT_IN_PREFIX)) return starterFromRecord(BUILT_IN_PRESETS, id, record);
  const name = field(record, 'name');
  if (typeof name !== 'string') return null;
  const groups = field(record, 'groups');
  const values = field(record, 'values');
  return {
    id,
    name,
    groups: Array.isArray(groups) ? groups.filter(isRecipeGroupId) : [],
    // Stored values are re-read through the recipe's own validation, as any recipe field is.
    values: isRecord(values) ? sanitizeRecipeValues(values) : {},
    createdAt: str(field(record, 'createdAt'), ''),
    deleted: field(record, 'deleted') === true,
  };
}

export function exportPresetFromRecord(id: ExportPresetId, record: EntityRecord): ExportPreset | null {
  if (id.startsWith(BUILT_IN_PREFIX)) return starterFromRecord(BUILT_IN_EXPORT_PRESETS, id, record);
  const name = field(record, 'name');
  if (typeof name !== 'string') return null;
  return {
    id,
    name,
    settings: exportSettingsFromJson(field(record, 'settings')),
    createdAt: str(field(record, 'createdAt'), ''),
    deleted: field(record, 'deleted') === true,
  };
}

class Changes<K extends string, V> {
  readonly set = new Map<K, V>();
  readonly remove: K[] = [];
  put(id: K, value: V | null): void {
    if (value === null) this.remove.push(id);
    else this.set.set(id, value);
  }
}

/**
 * Keeps a `LibraryView` in step with a store. Unchanged entities keep their
 * object, unchanged collections keep their map, and the view object itself
 * is replaced only when something in it changed. Collections are overlay
 * maps, so one change does not copy the whole library (spec 11).
 */
export class ViewCache {
  private current: MapsView = emptyView();
  private readonly deferred = new Map<string, ChangedEntity>();
  private readonly store: MergeStore;

  constructor(store: MergeStore) {
    this.store = store;
    this.rebuildAll();
  }

  get view(): LibraryView {
    if (this.deferred.size > 0) {
      const changed = [...this.deferred.values()];
      this.deferred.clear();
      this.update(changed);
    }
    return this.current;
  }

  /**
   * Records changes to apply when the view is next read, so a burst of
   * commands nobody reads in between (an import) rebuilds each entity once.
   */
  defer(changed: readonly ChangedEntity[]): boolean {
    for (const c of changed) this.deferred.set(`${c.kind}/${c.id}`, c);
    return changed.length > 0;
  }

  rebuildAll(): void {
    const all: ChangedEntity[] = [];
    for (const kind of ['asset', 'version', 'album', 'setting', 'preset', 'exportPreset'] as const) {
      for (const id of this.store.ids(kind)) all.push({ kind, id });
    }
    this.current = emptyView();
    this.update(all);
  }

  /** Returns whether the view changed. */
  update(changed: readonly ChangedEntity[]): boolean {
    if (changed.length === 0) return false;
    const assets = new Changes<AssetId, Asset>();
    const versions = new Changes<VersionId, Version>();
    const albums = new Changes<AlbumId, Album>();
    const presets = new Changes<PresetId, Preset>();
    const exportPresets = new Changes<ExportPresetId, ExportPreset>();
    const settings = new Map<string, Json>();
    const removedSettings: string[] = [];
    for (const { kind, id } of changed) {
      const record = this.store.get(kind, id);
      if (!record) continue;
      // The journal's entity ids, read back as the kind their record says.
      if (kind === 'asset') assets.put(readId(id), assetFromRecord(readId(id), record));
      else if (kind === 'version') versions.put(readId(id), versionFromRecord(readId(id), record));
      else if (kind === 'album') albums.put(readId(id), albumFromRecord(readId(id), record));
      else if (kind === 'preset') presets.put(readId(id), presetFromRecord(readId(id), record));
      else if (kind === 'exportPreset') exportPresets.put(readId(id), exportPresetFromRecord(readId(id), record));
      else {
        const value = settingFromRecord(record);
        if (value === undefined) removedSettings.push(id);
        else settings.set(id, value);
      }
    }
    this.current = {
      assets: this.current.assets.with(assets.set, assets.remove),
      versions: this.current.versions.with(versions.set, versions.remove),
      albums: this.current.albums.with(albums.set, albums.remove),
      settings: this.current.settings.with(settings, removedSettings),
      presets: this.current.presets.with(presets.set, presets.remove),
      exportPresets: this.current.exportPresets.with(exportPresets.set, exportPresets.remove),
    };
    return true;
  }
}
