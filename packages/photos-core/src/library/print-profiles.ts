/**
 * The printer profiles a library keeps, for the Edit view's print preview:
 * ICC files the user adds, stored in `Library data/print profiles/` (each
 * file tagged `lp.lib` and `lp.role: print-profile`, as previews are), and
 * recorded as synced settings, one key a profile (`printProfile.<id>`), so
 * two devices adding at once both keep theirs. Removing one writes null
 * under its key and trashes its file. What a profile says is checked by
 * the engine (`describePrintProfile`) before it is added; the records read
 * back from storage are untrusted and validated here.
 */

import type { FileId, StorageAdapter } from '../storage/types';
import { newId } from './ids';
import { ROLES } from './layout';
import type { Json, LibrarySession, LibraryView } from './types';
import { readId } from '../core/id';

export const PRINT_PROFILE_PREFIX = 'printProfile.';
export const PRINT_PROFILES_FOLDER = 'print profiles';
export const PRINT_PROFILES_ROLE = ROLES.printProfiles;
export const PRINT_PROFILE_ROLE = ROLES.printProfile;
/** The largest profile kept: the engine reads up to 16 MiB. */
export const MAX_PRINT_PROFILE_BYTES = 16 * 1024 * 1024;
const MAX_NAME = 200;

export type PrintProfileDevice = 'rgb' | 'cmyk';

export interface PrintProfile {
  readonly id: string;
  /** What the list shows: the profile's own description, else its file name. */
  readonly name: string;
  readonly fileId: FileId;
  readonly device: PrintProfileDevice;
  readonly bytes: number;
  readonly addedAt: string;
}

/** A setting's value as a profile record, or null when it is not one. */
export function parsePrintProfile(id: string, value: Json | undefined): PrintProfile | null {
  if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as { readonly [key: string]: Json };
  const { name, fileId, device, bytes, addedAt } = record;
  if (typeof name !== 'string' || name.length === 0 || name.length > MAX_NAME) return null;
  if (typeof fileId !== 'string' || fileId.length === 0 || fileId.length > 500) return null;
  if (device !== 'rgb' && device !== 'cmyk') return null;
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0 || bytes > MAX_PRINT_PROFILE_BYTES) return null;
  if (typeof addedAt !== 'string' || addedAt.length > 40) return null;
  if (id.length === 0 || id.length > 100) return null;
  return { id, name, fileId: readId<FileId>(fileId), device, bytes, addedAt };
}

/** The library's profiles, by name. */
export function readPrintProfiles(view: LibraryView): PrintProfile[] {
  const out: PrintProfile[] = [];
  for (const [key, value] of view.settings) {
    if (!key.startsWith(PRINT_PROFILE_PREFIX)) continue;
    const profile = parsePrintProfile(key.slice(PRINT_PROFILE_PREFIX.length), value);
    if (profile) out.push(profile);
  }
  return out.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/** A name to show: printable, trimmed and not too long; the fallback when nothing is left. */
export function printProfileName(description: string, fileName: string): string {
  const clean = (s: string) =>
    Array.from(s)
      .filter((c) => c >= ' ' && c !== '\u007f')
      .join('')
      .trim()
      .slice(0, MAX_NAME);
  return clean(description) || clean(fileName.replace(/\.(icc|icm)$/i, '')) || 'Printer profile';
}

async function profilesFolder(session: LibrarySession): Promise<FileId> {
  const { adapter, layout, libraryId } = session;
  const existing = (await adapter.listChildren(layout.dataId)).filter((c) => c.isFolder && c.properties['lp.role'] === PRINT_PROFILES_ROLE);
  // Two devices may each have made one: the lowest ID is the one, as with the library's own folders.
  const found = existing.map((c) => c.id).sort()[0];
  if (found) return found;
  const made = await adapter.createFolder(layout.dataId, PRINT_PROFILES_FOLDER, { 'lp.lib': libraryId, 'lp.role': PRINT_PROFILES_ROLE });
  return made.id;
}

export interface NewPrintProfile {
  readonly content: Blob;
  readonly name: string;
  readonly device: PrintProfileDevice;
}

/**
 * Stores the profile's file under `Library data/print profiles/` and
 * records it. The caller has had the engine read it first.
 */
export async function addPrintProfile(session: LibrarySession, profile: NewPrintProfile, now: () => Date = () => new Date()): Promise<PrintProfile> {
  if (profile.content.size === 0 || profile.content.size > MAX_PRINT_PROFILE_BYTES) {
    throw new Error(`A printer profile must be between 1 byte and ${MAX_PRINT_PROFILE_BYTES / (1024 * 1024)} MB.`);
  }
  const id = newId();
  const parentId = await profilesFolder(session);
  const stored = await session.adapter.createFile(
    {
      parentId,
      name: `${id}.icc`,
      mimeType: 'application/vnd.iccprofile',
      properties: { 'lp.lib': session.libraryId, 'lp.role': PRINT_PROFILE_ROLE },
    },
    profile.content,
  );
  const record: PrintProfile = {
    id,
    name: profile.name.slice(0, MAX_NAME),
    fileId: stored.id,
    device: profile.device,
    bytes: profile.content.size,
    addedAt: now().toISOString(),
  };
  session.setSetting(PRINT_PROFILE_PREFIX + id, { name: record.name, fileId: record.fileId, device: record.device, bytes: record.bytes, addedAt: record.addedAt });
  return record;
}

/** Forgets the profile and moves its file to the storage's trash. */
export async function removePrintProfile(session: LibrarySession, profile: PrintProfile): Promise<void> {
  session.setSetting(PRINT_PROFILE_PREFIX + profile.id, null);
  await session.whenDurable();
  await session.adapter.trash(profile.fileId);
}

/** The profile's bytes. */
export function readPrintProfile(adapter: Pick<StorageAdapter, 'readContent'>, profile: PrintProfile): Promise<Blob> {
  return adapter.readContent(profile.fileId);
}
