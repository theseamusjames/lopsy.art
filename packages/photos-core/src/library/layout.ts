/**
 * Finds or creates a library's folders (spec 6.5, Layout and Tags). Every
 * folder and file made here carries `lp.lib` and `lp.role`, and existing
 * ones are found by role, so a rerun after a partial creation fills the
 * gaps instead of making duplicates.
 */

import type { FileId, StorageAdapter, StoredFile } from '../storage/types';
import { DecodeError } from './gzip';
import { newId } from './ids';
import type { LibraryLayout } from './types';
import { isRecord } from '../core/json';

export const LIBRARY_SCHEMA_VERSION = 1;

/** Every `lp.role` a library's folders and files carry: the one list of them. */
export const ROLES = {
  library: 'library',
  originals: 'originals',
  documents: 'documents',
  exports: 'exports',
  data: 'data',
  journal: 'journal',
  snapshots: 'snapshots',
  previews: 'previews',
  devices: 'devices',
  manifest: 'library-json',
  settings: 'settings',
  readme: 'readme',
  deviceJournal: 'device-journal',
  segment: 'segment',
  snapshot: 'snapshot',
  device: 'device',
  original: 'original',
  preview: 'preview',
  export: 'export',
  sidecar: 'sidecar',
  cameraProfiles: 'camera-profiles',
  cameraProfile: 'camera-profile',
  printProfiles: 'print-profiles',
  printProfile: 'print-profile',
} as const;

export type StorageRole = (typeof ROLES)[keyof typeof ROLES];

/** The properties a library's file or folder carries: its library, its role, and any of `lp.asset`, `lp.sha`, `lp.device`. */
export function storageTags(
  libraryId: string,
  role: StorageRole,
  extra: { readonly 'lp.asset'?: string; readonly 'lp.sha'?: string; readonly 'lp.device'?: string } = {},
): Record<string, string> {
  return { 'lp.lib': libraryId, 'lp.role': role, ...extra };
}

export const FOLDER_NAMES = {
  library: 'Photonamous',
  originals: 'Originals',
  documents: 'Lopsy documents',
  exports: 'Exports',
  data: 'Library data',
  journal: 'journal',
  snapshots: 'snapshots',
  previews: 'previews',
  devices: 'devices',
} as const;

export const README_TEXT = `Photonamous library

This folder holds a photo library made by Photonamous.

- Originals/ holds your photos exactly as they were imported. Photonamous
  never changes or deletes them.
- Lopsy documents/ holds photos opened in Lopsy, as .lopsy files.
- Exports/ holds the files you exported.
- Library data/ is the library's database: edits, ratings, albums and
  previews. Do not edit, move or delete anything in it.

Files you add to this folder outside Photonamous (through Google Drive's
website or its desktop app) are not seen by the app. To add them, use
"Add from Google Drive" in Photonamous.
`;

export interface LibraryManifest {
  readonly libraryId: string;
  readonly schemaVersion: number;
  readonly createdAt: string;
  readonly folders: {
    readonly originals: FileId;
    readonly documents: FileId;
    readonly exports: FileId;
    readonly data: FileId;
    readonly journal: FileId;
    readonly snapshots: FileId;
    readonly previews: FileId;
    readonly devices: FileId;
  };
}

export interface EnsureLibraryOptions {
  readonly now?: () => number;
  /**
   * Use this library when its root exists, even if it is not the lowest
   * ID: a device keeps writing where its saved state is, and reads the
   * other roots' journals, so duplicate roots lose nothing.
   */
  readonly preferLibraryId?: string;
  /**
   * That library's root folder ID, looked up directly when a property
   * search misses it (Drive's search index can lag), so a device does not
   * switch roots and strand what it has not uploaded yet.
   */
  readonly preferRootId?: FileId;
}

export interface EnsuredLibrary {
  readonly layout: LibraryLayout;
  /** `library.json` as found or written. */
  readonly manifest: LibraryManifest;
  /** True when this call created the library's top folder. */
  readonly created: boolean;
  /**
   * Journal folders of other library roots of this account: two devices
   * that set up at the same moment each make one. Everyone writes to the
   * chosen root (lowest ID) and reads these too, so nothing written to the
   * other is lost; ops merge in any order, so merging the journals is valid.
   */
  readonly otherJournals: readonly { readonly libraryId: string; readonly journalId: FileId }[];
}

async function childByRole(adapter: StorageAdapter, parentId: FileId, role: string): Promise<StoredFile | undefined> {
  return pick((await adapter.listChildren(parentId)).filter((c) => c.isFolder && c.properties['lp.role'] === role));
}

/** Finds, without creating anything, the journal folders of the roots that were not chosen. */
async function otherJournalsOf(
  adapter: StorageAdapter,
  roots: readonly StoredFile[],
  chosen: FileId,
): Promise<{ libraryId: string; journalId: FileId }[]> {
  const out: { libraryId: string; journalId: FileId }[] = [];
  for (const root of roots) {
    const libraryId = root.properties['lp.lib'];
    if (root.id === chosen || !libraryId) continue;
    const data = await childByRole(adapter, root.id, ROLES.data);
    const journal = data ? await childByRole(adapter, data.id, ROLES.journal) : undefined;
    if (journal) out.push({ libraryId, journalId: journal.id });
  }
  return out;
}

/** When duplicates exist the lowest ID wins, so every device picks the same one. */
function pick(candidates: readonly StoredFile[]): StoredFile | undefined {
  return [...candidates].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0];
}

/**
 * Finds the folder by role among `children` (the parent's listing, read
 * once by the caller, so a library's folders cost one request per parent),
 * adopts an untagged one of the right name, or makes it and adds it there.
 */
async function ensureFolder(
  adapter: StorageAdapter,
  parentId: FileId,
  children: StoredFile[],
  name: string,
  libraryId: string,
  role: StorageRole,
): Promise<FileId> {
  const byRole = pick(children.filter((c) => c.isFolder && c.properties['lp.role'] === role));
  if (byRole) return byRole.id;
  // A folder of the right name the app made earlier but failed to tag is adopted, not duplicated.
  const byName = pick(children.filter((c) => c.isFolder && c.name === name && c.properties['lp.role'] === undefined));
  if (byName) {
    const tagged = await adapter.updateProperties(byName.id, storageTags(libraryId, role));
    children[children.indexOf(byName)] = tagged;
    return byName.id;
  }
  const made = await adapter.createFolder(parentId, name, storageTags(libraryId, role));
  children.push(made);
  return made.id;
}

export function parseManifest(value: unknown): LibraryManifest | null {
  if (!isRecord(value)) return null;
  const { libraryId, schemaVersion, createdAt, folders } = value;
  if (typeof libraryId !== 'string' || libraryId === '') return null;
  if (typeof schemaVersion !== 'number' || !Number.isInteger(schemaVersion)) return null;
  if (typeof createdAt !== 'string' || !isRecord(folders)) return null;
  const keys = ['originals', 'documents', 'exports', 'data', 'journal', 'snapshots', 'previews', 'devices'] as const;
  if (!keys.every((k) => typeof folders[k] === 'string')) return null;
  return {
    libraryId,
    schemaVersion,
    createdAt,
    folders: Object.fromEntries(keys.map((k) => [k, folders[k] as string])) as LibraryManifest['folders'],
  };
}

async function readManifest(adapter: StorageAdapter, file: StoredFile): Promise<LibraryManifest | null> {
  try {
    const text = await (await adapter.readContent(file.id)).text();
    return parseManifest(JSON.parse(text));
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof DecodeError) return null;
    throw error;
  }
}

function jsonBlob(value: unknown): Blob {
  return new Blob([JSON.stringify(value, null, 2) + '\n'], { type: 'application/json' });
}

/** Finds the user's library, or creates it, and returns its folder IDs. */
export async function ensureLibrary(adapter: StorageAdapter, options: EnsureLibraryOptions = {}): Promise<EnsuredLibrary> {
  const now = options.now ?? Date.now;
  let created = false;
  const roots = (await adapter.findByProperty('lp.role', ROLES.library)).filter((f) => f.isFolder);
  if (options.preferRootId !== undefined && !roots.some((r) => r.id === options.preferRootId)) {
    const stored = await adapter.getFile(options.preferRootId).catch(() => null);
    if (stored && stored.isFolder && !stored.trashed && stored.properties['lp.role'] === ROLES.library) roots.push(stored);
  }
  let root = roots.find((r) => options.preferLibraryId !== undefined && r.properties['lp.lib'] === options.preferLibraryId) ?? pick(roots);
  if (!root) {
    const top = await adapter.getRoot();
    root = await adapter.createFolder(top.id, FOLDER_NAMES.library, storageTags(newId(now()), ROLES.library));
    created = true;
  }
  let libraryId = root.properties['lp.lib'];
  if (!libraryId) {
    libraryId = newId(now());
    root = await adapter.updateProperties(root.id, { 'lp.lib': libraryId });
  }

  // The root and the data folder are each listed once: every folder, the README and the manifest are found in those two listings.
  const rootChildren = created ? [] : [...(await adapter.listChildren(root.id))];
  const originalsId = await ensureFolder(adapter, root.id, rootChildren, FOLDER_NAMES.originals, libraryId, ROLES.originals);
  const documentsId = await ensureFolder(adapter, root.id, rootChildren, FOLDER_NAMES.documents, libraryId, ROLES.documents);
  const exportsId = await ensureFolder(adapter, root.id, rootChildren, FOLDER_NAMES.exports, libraryId, ROLES.exports);
  const dataId = await ensureFolder(adapter, root.id, rootChildren, FOLDER_NAMES.data, libraryId, ROLES.data);
  const dataChildren = [...(await adapter.listChildren(dataId))];
  const journalId = await ensureFolder(adapter, dataId, dataChildren, FOLDER_NAMES.journal, libraryId, ROLES.journal);
  const snapshotsId = await ensureFolder(adapter, dataId, dataChildren, FOLDER_NAMES.snapshots, libraryId, ROLES.snapshots);
  const previewsId = await ensureFolder(adapter, dataId, dataChildren, FOLDER_NAMES.previews, libraryId, ROLES.previews);
  const devicesId = await ensureFolder(adapter, dataId, dataChildren, FOLDER_NAMES.devices, libraryId, ROLES.devices);

  if (!rootChildren.some((c) => !c.isFolder && c.properties['lp.role'] === ROLES.readme)) {
    await adapter.createFile(
      { parentId: root.id, name: 'README.txt', mimeType: 'text/plain', properties: storageTags(libraryId, ROLES.readme) },
      new Blob([README_TEXT], { type: 'text/plain' }),
    );
  }

  const folders = {
    originals: originalsId,
    documents: documentsId,
    exports: exportsId,
    data: dataId,
    journal: journalId,
    snapshots: snapshotsId,
    previews: previewsId,
    devices: devicesId,
  };
  const manifestFile = pick(dataChildren.filter((c) => !c.isFolder && c.properties['lp.role'] === ROLES.manifest));
  const existing = manifestFile ? await readManifest(adapter, manifestFile) : null;
  const manifest: LibraryManifest = {
    libraryId,
    schemaVersion: existing?.schemaVersion ?? LIBRARY_SCHEMA_VERSION,
    createdAt: existing?.createdAt ?? new Date(now()).toISOString(),
    folders,
  };
  const stale =
    !existing ||
    existing.libraryId !== libraryId ||
    Object.entries(folders).some(([k, id]) => existing.folders[k as keyof typeof folders] !== id);
  if (!manifestFile) {
    await adapter.createFile(
      { parentId: dataId, name: 'library.json', mimeType: 'application/json', properties: storageTags(libraryId, ROLES.manifest) },
      jsonBlob(manifest),
    );
  } else if (stale) {
    await adapter.updateContent(manifestFile.id, jsonBlob(manifest));
  }

  return {
    created,
    manifest,
    otherJournals: await otherJournalsOf(adapter, roots, root.id),
    layout: {
      libraryId,
      rootId: root.id,
      originalsId,
      documentsId,
      exportsId,
      dataId,
      journalId,
      snapshotsId,
      previewsId,
      devicesId,
    },
  };
}
