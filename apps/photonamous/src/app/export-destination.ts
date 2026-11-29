/**
 * Where exports went last on this device (the Export dialog's split
 * button), so the dialog opens on it next time. Kept in this browser's
 * local storage: it is a habit of the person at this computer, not part of
 * the library.
 */

import { exportSettingsFromJson, type ExportSettings } from '@lopsy/photos-core/export/types';
import type { ExportDestinationChoice } from './backend';

const KEY = 'photonamous.exportDestination';
const SETTINGS_KEY = 'photonamous.exportSettings';

export function parseDestination(value: string | null): ExportDestinationChoice {
  return value === 'download' || value === 'both' ? value : 'library';
}

/** The destination chosen last here; the library's Exports folder when none was, or storage is unavailable. */
export function rememberedDestination(): ExportDestinationChoice {
  try {
    return parseDestination(localStorage.getItem(KEY));
  } catch {
    return 'library';
  }
}

export function rememberDestination(destination: ExportDestinationChoice): void {
  try {
    localStorage.setItem(KEY, destination);
  } catch {
    // Private browsing, or storage turned off: the choice lasts as long as the dialog.
  }
}

/**
 * The choices the last export here was made with (file type, size, border,
 * details, names), so the dialog opens on them instead of the defaults:
 * someone who set up a border and their copyright line finds them again.
 * Read back as an export preset is, so anything it cannot make sense of
 * falls back to a default. Null when nothing was exported here yet.
 */
export function rememberedSettings(): ExportSettings | null {
  try {
    const stored = localStorage.getItem(SETTINGS_KEY);
    return stored === null ? null : exportSettingsFromJson(JSON.parse(stored) as unknown);
  } catch {
    return null;
  }
}

export function rememberSettings(settings: ExportSettings): void {
  try {
    // Keeping where photos were taken is chosen each time, never found already chosen: the choice is out of sight
    // in its tab, and the photos of the next export are not the ones it was made for.
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...settings, removeLocation: true }));
  } catch {
    // As rememberDestination: the choices last as long as the dialog.
  }
}

export interface DestinationWords {
  /** The split button's label and menu item. */
  readonly label: string;
  /** Said under the item in the menu. */
  readonly hint: string;
}

/** The split button's words for each destination, for a library in `where` ("Google Drive", "your library"). */
export function destinationWords(where: string): Readonly<Record<ExportDestinationChoice, DestinationWords>> {
  return {
    library: { label: `Save to ${where}`, hint: `The Exports folder in ${where}` },
    both: { label: 'Save and download', hint: `The Exports folder in ${where}, and this computer’s downloads` },
    download: { label: 'Download only', hint: `This computer’s downloads. Nothing is added to ${where}` },
  };
}

/**
 * What a finished export says it did. `saved` is the number of photos
 * exported, `zipName` the zip they were downloaded in (null when they were
 * downloaded as files), and `libraryFolder` the folder the library is kept
 * in where the storage shows one (Google Drive's "Photonamous"), so the
 * path can be followed from the top.
 */
export function exportResultWords(
  destination: ExportDestinationChoice,
  saved: number,
  folder: string,
  where: string,
  zipName: string | null,
  libraryFolder: string | null = null,
): string {
  const photos = saved === 1 ? '1 photo' : `${saved} photos`;
  if (saved === 0) return 'No photo was exported.';
  const down = zipName !== null ? `downloaded as ${zipName}` : saved === 1 ? 'downloaded' : 'downloaded as separate files';
  // Where to look for them: the folder's place in the library.
  const place = `${libraryFolder !== null ? `${libraryFolder} › ` : ''}Exports › ${folder} in ${where}`;
  if (destination === 'library') return `Exported ${photos} to ${place}.`;
  if (destination === 'download') return `Exported ${photos}: ${down}.`;
  return `Exported ${photos} to ${place}, and ${down}.`;
}

/**
 * What an export stopped part way left: the photos already saved stay in
 * their folder, and nothing is downloaded (a download is handed over only
 * when the export is whole).
 */
export function exportStoppedWords(
  destination: ExportDestinationChoice,
  saved: number,
  total: number,
  folder: string,
  where: string,
  libraryFolder: string | null = null,
): string {
  if (destination === 'download') return 'Export stopped. Nothing was downloaded.';
  if (saved === 0) return 'Export stopped. No photo was exported.';
  const place = `${libraryFolder !== null ? `${libraryFolder} › ` : ''}Exports › ${folder} in ${where}`;
  const kept = `Export stopped: ${saved} of ${total} photos ${saved === 1 ? 'was' : 'were'} saved to ${place}.`;
  return destination === 'both' ? `${kept} Nothing was downloaded.` : kept;
}
