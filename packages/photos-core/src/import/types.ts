/**
 * Import contracts (spec 5.3, 6.8). Metadata and embedded previews are read
 * from the file's bytes by pure code that runs in a worker or in Node.
 * Rendering thumbnails needs the browser, so it is injected.
 */

import type { AssetId, CameraInfo, ExposureInfo, GpsInfo, ImageFormat, PresetId } from '../library/types';
import type { BrowserDecodedFormat } from '../library/formats';
import type { Problem } from '../core/problem';
import type { LocalDateTime } from './capture-time';
import type { Orientation } from '../library/orientation';

export interface ImageMetadata {
  readonly format: ImageFormat;
  readonly mimeType: string;
  /** Oriented size, when the file says. */
  readonly width: number | null;
  readonly height: number | null;
  /** EXIF orientation; 1 when absent. */
  readonly orientation: Orientation;
  /** DateTimeOriginal as the camera's local time, with the offset when the file has one. */
  readonly capturedAt: LocalDateTime | null;
  readonly camera: CameraInfo | null;
  readonly lens: string | null;
  readonly exposure: ExposureInfo | null;
  readonly gps: GpsInfo | null;
}

export interface EmbeddedPreview {
  /** A JPEG the camera stored in the file (or the file itself for a JPEG). */
  readonly blob: Blob;
  /** Size as decoded with the blob's own orientation applied, before `orientation`. */
  readonly width: number | null;
  readonly height: number | null;
  /**
   * EXIF orientation still to apply when showing the preview. Camera
   * previews are usually stored unrotated.
   *
   * Relative to a decode that applies the blob's own EXIF orientation, as
   * browsers do (`<img>`, `createImageBitmap`'s default 'from-image'): a
   * RAF's JPEG carries the camera's tag, so this is 1 for it; a DNG
   * preview usually has no EXIF, so this is IFD0's orientation.
   */
  readonly orientation: Orientation;
  /**
   * What to render when the browser cannot decode `blob`: a HEIC's
   * embedded JPEG, where the file itself (HEVC) decodes only in some
   * browsers. Absent when there is nothing else to try.
   */
  readonly fallback?: EmbeddedPreview;
}

export interface InspectedImage {
  readonly metadata: ImageMetadata;
  readonly preview: EmbeddedPreview | null;
}

/** Renders a downscaled JPEG. The browser implementation uses createImageBitmap and OffscreenCanvas. */
export interface PreviewRenderer {
  render(
    source: Blob,
    maxSize: number,
    orientation: number,
  ): Promise<{ readonly blob: Blob; readonly width: number; readonly height: number }>;
}

export type ImportItemState =
  | 'queued'
  | 'reading'
  /** Copied into staging on this device, waiting to upload (spec 6.8). */
  | 'staged'
  | 'duplicate'
  | 'unsupported'
  | 'uploading'
  | 'verifying'
  | 'done'
  | 'failed'
  /** The JPEG half of a RAW+JPEG pair, left out because `rawPlusJpeg` is 'raw-only'. */
  | 'skipped'
  /** Not imported because the import was stopped (Stop). Not a failure. */
  | 'stopped';

/** Why a file is not a photo the library takes ('unsupported'). */
export type ImportRefusalCode =
  /** Not a format the importer reads (by its bytes, or its type in storage). */
  | 'not-a-photo'
  /** Larger than `MAX_ORIGINAL_BYTES`. */
  | 'too-large'
  /** A Lopsy document: saved from Lopsy, never imported. */
  | 'lopsy-document'
  /** A folder picked in storage. */
  | 'folder'
  /** A file in the storage's trash. */
  | 'in-trash';

/** Why a file that should have imported did not ('failed'). */
export type ImportFailureCode =
  /** A picked file storage no longer has, or does not share with the app. */
  | 'not-found'
  /** Nothing to read: a resumed file with no content. */
  | 'no-content'
  /** The copy staged on this device no longer matches the file it was made from. */
  | 'staged-copy-damaged'
  /** The download does not match the checksum storage reports. */
  | 'checksum-mismatch'
  /** Anything else: the storage's, the library's or the app's own sentence (shown-message.ts). */
  | 'error';

/** Why a file was left out on purpose ('skipped'). */
export type ImportSkipCode =
  /** An `.xmp` sidecar, applied to its photo. */
  | 'sidecar-applied'
  /** An `.xmp` sidecar, not applied (the import was asked not to). */
  | 'sidecar-not-applied'
  /** An `.xmp` sidecar with no photo of its name in the batch. */
  | 'sidecar-unmatched'
  /** The JPEG half of a RAW+JPEG pair, with `rawPlusJpeg` 'raw-only'. */
  | 'pair-half';

/** What an item says on its way or once imported, beside its state. */
export type ImportNoteCode =
  /** Waiting in the queue for a resume: Pause, a full storage, or a library that could not be written. */
  | 'paused'
  /** An upload that failed is set aside to try again at a resume. */
  | 'waiting-to-retry'
  /** An upload that failed is tried again after a wait. */
  | 'retrying'
  /** No copy on this device: closing the tab stops the upload. */
  | 'not-staged'
  /** Imported without a preview, because the browser cannot decode the format (`format`). */
  | 'no-preview'
  /** Imported without a preview: rendering it failed. */
  | 'preview-not-rendered'
  /** Imported; a preview could not be stored. */
  | 'preview-not-uploaded'
  /** Imported; its sidecar could not be read. */
  | 'sidecar-unreadable'
  /** A duplicate whose sidecar was applied to the photo already in the library. */
  | 'sidecar-applied'
  /** A duplicate whose sidecar was not applied: the photo in the library has edits of its own. */
  | 'sidecar-not-applied';

export type ImportRefusal = Problem<ImportRefusalCode>;
export type ImportFailure = Problem<ImportFailureCode>;
export type ImportSkip = Problem<ImportSkipCode>;
export type ImportNote =
  | Problem<Exclude<ImportNoteCode, 'no-preview'>>
  | (Problem<'no-preview'> & { readonly format: BrowserDecodedFormat });

interface ImportItemFacts {
  readonly id: string;
  readonly fileName: string;
  readonly byteSize: number;
  readonly sentBytes: number;
}

/** On its way: in the queue (perhaps paused or waiting to retry: `note`), being read, staged, uploading or verifying. */
export interface ImportItemInFlight extends ImportItemFacts {
  readonly state: 'queued' | 'reading' | 'staged' | 'uploading' | 'verifying';
  readonly assetId: null;
  readonly note: ImportNote | null;
}

/** In the library: imported (`done`), or already there (`duplicate`, the photo it duplicates). */
export interface ImportItemImported extends ImportItemFacts {
  readonly state: 'done' | 'duplicate';
  readonly assetId: AssetId;
  readonly note: ImportNote | null;
}

export interface ImportItemRefused extends ImportItemFacts {
  readonly state: 'unsupported';
  readonly assetId: null;
  readonly reason: ImportRefusal;
}

export interface ImportItemFailed extends ImportItemFacts {
  readonly state: 'failed';
  readonly assetId: null;
  readonly reason: ImportFailure;
}

export interface ImportItemSkipped extends ImportItemFacts {
  readonly state: 'skipped';
  readonly assetId: null;
  readonly reason: ImportSkip;
}

export interface ImportItemStopped extends ImportItemFacts {
  readonly state: 'stopped';
  readonly assetId: null;
}

/** One file of an import, by its state: each state carries what it needs and nothing else (import/item.ts moves it). */
export type ImportItem = ImportItemInFlight | ImportItemImported | ImportItemRefused | ImportItemFailed | ImportItemSkipped | ImportItemStopped;

export interface ImportProgress {
  readonly items: readonly ImportItem[];
  readonly finished: boolean;
  /**
   * The storage refused the sign-in and no new token can be had without
   * the person: the job's storage calls wait in the session's adapter,
   * nothing failed, and it carries on by itself after Reconnect. Never set
   * by the jobs themselves: the app adds it from its token source's state
   * (its `flagSignInWait`). Absent means false.
   */
  readonly needsSignIn?: boolean;
  /**
   * Stop was pressed: the job ends at once (finished soon after, items not
   * imported are 'stopped'), and what it had half done is cleared away.
   */
  readonly stopped?: boolean;
}

export interface ImportOptions {
  /** Skip files whose SHA-256 is already in the library. Default true. */
  readonly skipDuplicates: boolean;
  /** For RAW+JPEG pairs: keep both (paired) or only the RAW. Default 'both'. */
  readonly rawPlusJpeg: 'both' | 'raw-only';
  /** How many files upload at once. Default 3. */
  readonly concurrency: number;
  /**
   * Apply `.xmp` sidecars found next to photos in the batch (ratings,
   * labels, keywords, title, caption, basic edits). Default true. The
   * sidecars themselves are never imported as photos.
   */
  readonly applySidecars?: boolean;
  /**
   * A saved or built-in edit preset (library/presets.ts) the new versions
   * start from. Ignored when the import is given a `recipe` directly, or
   * when no such preset exists.
   */
  readonly presetId?: PresetId;
}

export interface ImportJob {
  readonly id: string;
  getProgress(): ImportProgress;
  subscribe(listener: () => void): () => void;
  /**
   * Stop: ends the job at once, paused or not. Unfinished items are
   * 'stopped' (not failed); work in flight is aborted, and a file that had not
   * reached the library is not added: its part-uploaded original is trashed
   * and its staged copy deleted. Photos already imported stay. A stopped job
   * is never resumed.
   */
  cancel(): void;
  /**
   * Stops for now: in-flight uploads are aborted, and unfinished items stay
   * in the queue store for `resumeImports` (shown as 'queued' with a
   * 'paused' note). Without a queue store it is the same as `cancel`.
   */
  pause(): void;
  /**
   * Resolves when every item has finished, failed or been skipped, or the
   * job was paused. A job waiting for sign-in (`needsSignIn`) has not
   * finished: it waits, however long, for a token or for pause or cancel.
   */
  readonly finished: Promise<ImportProgress>;
}
