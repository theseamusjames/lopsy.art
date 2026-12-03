/**
 * Export contracts (spec 5.5, 6.11): the job, its items and its result.
 * Rendering needs the engine, so it is injected; naming, metadata,
 * packaging and writing are plain code. The settings are `settings.ts`.
 */

import type { Asset, AssetId, Version, VersionId } from '../library/types';
import type { FileId } from '../storage/types';
import type { Problem } from '../core/problem';
import type { ExportSettings } from './settings';

export type ExportDestination =
  /** `Exports/<folderName>/` in the library's storage. */
  | { readonly kind: 'library'; readonly folderName: string }
  /** Blobs handed back to the app; several are also packed into one zip. */
  | { readonly kind: 'download'; readonly zipName?: string }
  /** Both: each file written to `Exports/<folderName>/` and handed back or zipped. */
  | { readonly kind: 'both'; readonly folderName: string; readonly zipName?: string };

/**
 * Renders a version at the settings' size and format. The app implements
 * it with the engine. For 'hdr-jpeg' it also writes the EXIF the settings
 * ask for (`buildExportExif`) into the base picture before the gain map is
 * joined to it (exif-writer.ts `metadataWrittenByRenderer`).
 */
export interface ExportRenderer {
  render(asset: Asset, version: Version, settings: ExportSettings, signal: AbortSignal): Promise<Blob>;
}

/** 'cancelled': not made, because the export was stopped first. Not a failure. */
export type ExportItemState = 'queued' | 'rendering' | 'writing' | 'done' | 'failed' | 'cancelled';

export type ExportFailureCode =
  /** The settings are not ones the export accepts (`exportSettingsProblem`). */
  | 'settings'
  /** A download held in memory would pass its limit (`DOWNLOAD_LIMIT`). */
  | 'download-limit'
  /** The zip the file was only for could not be written. */
  | 'zip'
  /** The photo or version is no longer in the library. */
  | 'not-found'
  /** The render, the storage or anything else, in its own words (shown-message.ts). */
  | 'error';

/** Why an item failed: a code to decide by, and the sentence a person is shown. */
export type ExportFailure = Problem<ExportFailureCode>;

export interface ExportItem {
  readonly id: string;
  readonly assetId: AssetId;
  readonly versionId: VersionId;
  readonly state: ExportItemState;
  /** Chosen when the item is written. */
  readonly fileName: string | null;
  readonly byteSize: number | null;
  /** The written file, for library exports. */
  readonly fileId: FileId | null;
  /** Set when, and only when, the item `failed`. */
  readonly error: ExportFailure | null;
}

export interface ExportProgress {
  readonly items: readonly ExportItem[];
  readonly finished: boolean;
}

export interface ExportedFile {
  readonly name: string;
  readonly blob: Blob;
}

export interface ExportResult extends ExportProgress {
  /**
   * Download exports: every file made, in selection order. Empty when the
   * files went into a zip written to a sink as they were made (`zipEntries`).
   */
  readonly files: readonly ExportedFile[];
  /** Download exports of more than one file, zipped and kept: all of them in one stored zip. Null when the zip was written to a sink. */
  readonly zip: ExportedFile | null;
  /** How many files went into a zip written to the sink the export was given; 0 without one, and 0 when that zip broke (discard it). */
  readonly zipEntries: number;
  /**
   * Why the zip could not be written or finished, or null. The files saved
   * to the library are still exported; a kept zip's files are still in
   * `files`, to hand over one by one.
   */
  readonly zipError: string | null;
  /** Library exports: the `Exports/<folderName>/` folder, once created. */
  readonly folderId: FileId | null;
}

export interface ExportJob {
  readonly id: string;
  getProgress(): ExportProgress;
  subscribe(listener: () => void): () => void;
  cancel(): void;
  /** Resolves when every item has finished or failed; never rejects. */
  readonly finished: Promise<ExportResult>;
}
