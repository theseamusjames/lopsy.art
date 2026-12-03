/** Settings that belong to this device, kept in localStorage. */

import { parseKeepOriginals, type KeepOriginals } from '@lopsy/photos-core/cache/keep-originals';
import type { DrivePicker } from '../import/drive-picker';
import { storedValue } from './stored-value';

export type DriveAddMode = 'move' | 'leave';

export const KEEP_ORIGINALS_KEY = 'photonamous.keep-originals';

const keepOriginals = storedValue<KeepOriginals>(KEEP_ORIGINALS_KEY, parseKeepOriginals, String);

export function loadKeepOriginals(): KeepOriginals {
  return keepOriginals.read();
}

export function saveKeepOriginals(mode: KeepOriginals): void {
  keepOriginals.write(mode);
}

export const DRIVE_ADD_KEY = 'photonamous.drive-add';

/** Files added from Drive move into Originals/ unless the user chose to leave them where they are. */
export function parseDriveAddMode(raw: string | null): DriveAddMode {
  return raw === 'leave' ? 'leave' : 'move';
}

const driveAddMode = storedValue<DriveAddMode>(DRIVE_ADD_KEY, parseDriveAddMode, String);

export function loadDriveAddMode(): DriveAddMode {
  return driveAddMode.read();
}

export function saveDriveAddMode(mode: DriveAddMode): void {
  driveAddMode.write(mode);
}

export const DRIVE_PICKER_KEY = 'photonamous.drive-picker';

/** Where the user chose to see Google's Picker on this device; null when they have not chosen. */
export function parseDrivePicker(raw: string | null): DrivePicker | null {
  return raw === 'page' || raw === 'window' ? raw : null;
}

const drivePicker = storedValue<DrivePicker | null>(DRIVE_PICKER_KEY, parseDrivePicker, String);

export function loadDrivePicker(): DrivePicker | null {
  return drivePicker.read();
}

export function saveDrivePicker(picker: DrivePicker): void {
  drivePicker.write(picker);
}

/** The words for a repair's findings. */
export function describeHealth(report: {
  readonly assetsChecked: number;
  readonly missing: readonly string[];
  readonly trashed: readonly string[];
  readonly changed: readonly string[];
  readonly orphans: readonly string[];
  readonly leftovers?: readonly string[];
}): string[] {
  const lines: string[] = [];
  const n = (count: number, one: string, many: string) => `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;
  if (report.missing.length > 0) lines.push(`${n(report.missing.length, 'original is', 'originals are')} missing from storage.`);
  if (report.trashed.length > 0) lines.push(`${n(report.trashed.length, 'original is', 'originals are')} in the trash.`);
  if (report.changed.length > 0) lines.push(`${n(report.changed.length, 'original has', 'originals have')} been changed outside Photonamous.`);
  if (report.orphans.length > 0) lines.push(`${n(report.orphans.length, 'photo is', 'photos are')} in Originals but not in the library.`);
  const leftovers = report.leftovers?.length ?? 0;
  if (leftovers > 0) lines.push(`${n(leftovers, 'original of a deleted photo is', 'originals of deleted photos are')} still outside the trash.`);
  if (lines.length === 0) lines.push(`All ${n(report.assetsChecked, 'original is', 'originals are')} where they should be.`);
  return lines;
}
