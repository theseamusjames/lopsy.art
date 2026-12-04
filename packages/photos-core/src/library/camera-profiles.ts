/**
 * Camera profiles the user adds (DNG camera profile files, `.dcp`): kept
 * as files in the library, so every device that opens it has them. The
 * engine reads and checks the file (`lopsy_core::dcp`); here it is only
 * bytes and the few facts the menu needs, which the caller gives from the
 * engine's reading.
 *
 * On storage: `Library data/Camera profiles/<name>.dcp`, made when the
 * first profile is added. The folder carries `lp.role` `camera-profiles`,
 * each file `lp.role` `camera-profile` and
 *
 * - `lp.profile`: the profile's id without its prefix, the first 16 hex
 *   digits of the file's SHA-256, so the same file added twice, on any
 *   device, is one profile;
 * - `lp.camera`: the camera it is for (the file's UniqueCameraModel), and
 *   `lp.name`: its name, each cut to fit Drive's 124 bytes a property.
 *
 * Files are found by role (`findByProperty`), never by name or folder; a
 * trashed file is a removed profile. A recipe names a profile by its id,
 * `dcp:<16 hex>` (`CAMERA_PROFILE_PREFIX`), as `profile.id`. Nothing here
 * goes through the journal: the files are the record.
 */

import type { FileId, StorageAdapter, StoredFile } from '../storage/types';
import type { LibraryLayout } from './types';
import { ROLES } from './layout';
import { LibraryError } from '../core/errors';

export const CAMERA_PROFILE_ROLE = ROLES.cameraProfile;
export const CAMERA_PROFILES_FOLDER_ROLE = ROLES.cameraProfiles;
export const CAMERA_PROFILES_FOLDER_NAME = 'Camera profiles';
/** A recipe's `profile.id` for a profile the user added starts with this. */
export const CAMERA_PROFILE_PREFIX = 'dcp:';
/** The largest profile file kept (the engine reads no larger). */
export const MAX_CAMERA_PROFILE_BYTES = 16 << 20;

/** A profile in the library. */
export interface CameraProfileRef {
  /** `dcp:<16 hex>`, the recipe's `profile.id`. */
  readonly id: string;
  readonly name: string;
  /** The camera it is for, as the file names it. */
  readonly cameraModel: string;
  readonly fileId: FileId;
  readonly size: number;
}

export class CameraProfileTooLargeError extends LibraryError {
  constructor() {
    super('camera-profile-too-large', 'This file is larger than a camera profile can be');
    this.name = 'CameraProfileTooLargeError';
  }
}

/** Whether a recipe's profile id is one the user added. */
export function isCameraProfileId(id: string): boolean {
  return id.startsWith(CAMERA_PROFILE_PREFIX) && /^[0-9a-f]{16}$/.test(id.slice(CAMERA_PROFILE_PREFIX.length));
}

/** The id of a profile file: `dcp:` and the first 16 hex digits of its SHA-256. */
export async function cameraProfileId(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes.slice().buffer));
  const hex = Array.from(digest.subarray(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
  return CAMERA_PROFILE_PREFIX + hex;
}

const encoder = new TextEncoder();

/** `value` cut, by whole characters, so that `key` and it fit Drive's 124 bytes. */
export function fitProperty(key: string, value: string): string {
  const room = 124 - encoder.encode(key).length;
  let out = '';
  for (const ch of value) {
    if (encoder.encode(out + ch).length > room) break;
    out += ch;
  }
  return out;
}

function refOf(file: StoredFile): CameraProfileRef | null {
  const hash = file.properties['lp.profile'];
  if (file.isFolder || file.trashed || typeof hash !== 'string' || !/^[0-9a-f]{16}$/.test(hash)) return null;
  return {
    id: CAMERA_PROFILE_PREFIX + hash,
    name: file.properties['lp.name'] || file.name.replace(/\.dcp$/i, ''),
    cameraModel: file.properties['lp.camera'] ?? '',
    fileId: file.id,
    size: file.size,
  };
}

/**
 * The library's profiles, by name. One file per id: where two devices
 * added the same file, the lowest file id is kept, as every device picks.
 */
export async function listCameraProfiles(adapter: StorageAdapter, libraryId: string): Promise<CameraProfileRef[]> {
  const files = (await adapter.findByProperty('lp.role', CAMERA_PROFILE_ROLE)).filter((f) => f.properties['lp.lib'] === libraryId);
  const byId = new Map<string, CameraProfileRef>();
  for (const file of [...files].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const ref = refOf(file);
    if (ref && !byId.has(ref.id)) byId.set(ref.id, ref);
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1));
}

async function profilesFolder(adapter: StorageAdapter, layout: LibraryLayout): Promise<FileId> {
  const children = await adapter.listChildren(layout.dataId);
  const found = children
    .filter((c) => c.isFolder && c.properties['lp.role'] === CAMERA_PROFILES_FOLDER_ROLE)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0];
  if (found) return found.id;
  const tags = { 'lp.lib': layout.libraryId, 'lp.role': CAMERA_PROFILES_FOLDER_ROLE };
  return (await adapter.createFolder(layout.dataId, CAMERA_PROFILES_FOLDER_NAME, tags)).id;
}

/** A file name from the profile's name: what a person would recognise in Drive. */
function fileNameFor(name: string, id: string): string {
  const clean = Array.from(name, (ch) => (ch.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(ch) ? ' ' : ch))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return `${clean || id.slice(CAMERA_PROFILE_PREFIX.length)}.dcp`;
}

/**
 * Adds a profile file the engine has read (`info` is its reading); the
 * one already there when the same file was added before. Throws
 * `CameraProfileTooLargeError` past `MAX_CAMERA_PROFILE_BYTES`.
 */
export async function addCameraProfile(
  adapter: StorageAdapter,
  layout: LibraryLayout,
  bytes: Uint8Array,
  info: { readonly name: string; readonly cameraModel: string },
): Promise<CameraProfileRef> {
  if (bytes.length > MAX_CAMERA_PROFILE_BYTES) throw new CameraProfileTooLargeError();
  const id = await cameraProfileId(bytes);
  const existing = (await listCameraProfiles(adapter, layout.libraryId)).find((p) => p.id === id);
  if (existing) return existing;
  const folderId = await profilesFolder(adapter, layout);
  const properties = {
    'lp.lib': layout.libraryId,
    'lp.role': CAMERA_PROFILE_ROLE,
    'lp.profile': id.slice(CAMERA_PROFILE_PREFIX.length),
    'lp.camera': fitProperty('lp.camera', info.cameraModel),
    'lp.name': fitProperty('lp.name', info.name),
  };
  const file = await adapter.createFile(
    { parentId: folderId, name: fileNameFor(info.name, id), mimeType: 'application/octet-stream', properties },
    new Blob([bytes.slice().buffer]),
  );
  const ref = refOf(file);
  if (!ref) throw new Error('The camera profile was stored without its properties');
  return ref;
}

/** A profile's bytes, checked against its size limit. */
export async function readCameraProfile(adapter: StorageAdapter, ref: CameraProfileRef): Promise<Uint8Array> {
  if (ref.size > MAX_CAMERA_PROFILE_BYTES) throw new CameraProfileTooLargeError();
  const blob = await adapter.readContent(ref.fileId);
  if (blob.size > MAX_CAMERA_PROFILE_BYTES) throw new CameraProfileTooLargeError();
  return new Uint8Array(await blob.arrayBuffer());
}

/** Removes a profile from the library: its file goes to the storage's trash. Recipes that name it fall back to the camera's look. */
export async function removeCameraProfile(adapter: StorageAdapter, ref: CameraProfileRef): Promise<void> {
  await adapter.trash(ref.fileId);
}
