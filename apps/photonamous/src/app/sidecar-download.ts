/**
 * Saves photos' XMP sidecars as downloads, for moving to other software
 * (photos-core `exportSidecars`): a few as loose `.xmp` files, more than
 * `SIDECAR_ZIP_ABOVE` as one zip. The backends call it with their host's
 * `download`.
 */

import type { AssetId, LibrarySession } from '@lopsy/photos-core/library/types';
import { exportSidecars, type SidecarExportOptions } from '@lopsy/photos-core/xmp/export';

/** What a sidecar download did, for the words after it. */
export interface SidecarDownload {
  /** Sidecars handed to the browser, loose or in the zip. */
  readonly saved: number;
  /** Photos whose sidecar could not be made (gone from the library, a zip that broke). */
  readonly failed: number;
}

/** How long apart loose files are handed to the browser: one after another at once, and browsers drop some. */
const DOWNLOAD_GAP_MS = 200;

export const SIDECAR_ZIP_NAME = 'XMP sidecars.zip';

export async function downloadSidecars(
  session: Pick<LibrarySession, 'getView' | 'adapter' | 'libraryId'>,
  assetIds: readonly AssetId[],
  download: (blob: Blob, name: string) => void,
  options: Pick<SidecarExportOptions, 'kelvinScaleFor' | 'signal'> = {},
): Promise<SidecarDownload> {
  const result = await exportSidecars(session, assetIds, { kind: 'download', zipName: SIDECAR_ZIP_NAME }, options);
  if (result.zip) {
    download(result.zip.blob, result.zip.name);
    return { saved: result.zipEntries, failed: result.errors.length };
  }
  let saved = 0;
  for (const file of result.files) {
    if (!file.blob) continue;
    if (saved > 0) await new Promise((resolve) => setTimeout(resolve, DOWNLOAD_GAP_MS));
    download(file.blob, file.name);
    saved++;
  }
  return { saved, failed: result.errors.length };
}
