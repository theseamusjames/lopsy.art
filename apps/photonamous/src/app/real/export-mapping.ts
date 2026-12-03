/** Translates the Export dialog's request to photos-core's export job, and its progress back. Pure. */

import type { LibraryView, VersionId } from '@lopsy/photos-core/library/types';
import type { ExportSelection } from '@lopsy/photos-core/export/exporter';
import { DEFAULT_EXPORT_SETTINGS, type ExportDestination, type ExportProgress as CoreProgress, type ExportSettings } from '@lopsy/photos-core/export/types';
import type { ExportProgress, ExportRequest } from '../backend';
import { extrasOf, withExtras } from '../../library/export-size';

/** The whole settings the request asks for: the dialog's choices over its preset's, over the defaults. Without extras, the preset's size. */
export function toExportSettings(request: ExportRequest): ExportSettings {
  const settings: ExportSettings = {
    ...DEFAULT_EXPORT_SETTINGS,
    ...(request.base ?? {}),
    format: request.format,
    colorSpace: request.colorSpace ?? 'srgb',
    quality: Math.min(1, Math.max(0.01, request.quality / 100)),
  };
  return withExtras(settings, request.extras ?? extrasOf(settings));
}

/** What to hand the browser after a download export: the zip, or each file when asked for separate files. */
export function filesToDownload(
  result: { readonly zip: { name: string; blob: Blob } | null; readonly files: readonly { name: string; blob: Blob }[] },
  zip: boolean,
): { name: string; blob: Blob }[] {
  if (zip && result.zip) return [result.zip];
  return [...result.files];
}

/** A name safe as a folder or zip name. */
export function exportFolderName(name: string, fallback: string): string {
  const cleaned = name
    .trim()
    .replace(/[/\\:*?"<>|]+/g, '-')
    .replace(/[. ]+$/, '');
  return cleaned === '' ? fallback : cleaned;
}

export function toExportDestination(request: ExportRequest, fallbackName: string): ExportDestination {
  const name = exportFolderName(request.name, fallbackName);
  if (request.destination === 'library') return { kind: 'library', folderName: name };
  if (request.destination === 'both') return { kind: 'both', folderName: name, zipName: `${name}.zip` };
  return { kind: 'download', zipName: `${name}.zip` };
}

/** The versions to export with their assets; versions no longer in the library are left out. */
export function toExportSelection(view: LibraryView, versionIds: readonly VersionId[]): ExportSelection[] {
  const out: ExportSelection[] = [];
  for (const versionId of versionIds) {
    const version = view.versions.get(versionId);
    if (!version || version.deleted) continue;
    const asset = view.assets.get(version.assetId);
    if (!asset || asset.deleted) continue;
    out.push({ assetId: asset.id, versionId });
  }
  return out;
}

/** The error photos-core's export job gives the items a cancelled export did not make. */
export const CANCELLED = 'Cancelled';

export function fromCoreProgress(progress: CoreProgress): ExportProgress {
  let done = 0;
  let stopped = 0;
  const failures: { versionId: VersionId; error: string }[] = [];
  for (const item of progress.items) {
    if (item.state === 'done') done++;
    else if (item.state === 'failed') {
      // A photo a stopped export never made did not fail.
      if (item.error === CANCELLED) stopped++;
      else {
        done++;
        failures.push({ versionId: item.versionId, error: item.error ?? 'Failed' });
      }
    }
  }
  return { total: progress.items.length, done, failures, stopped, finished: progress.finished };
}
