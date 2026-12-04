/**
 * The steps both import jobs take, written once: reading a file within a
 * memory budget, the duplicate index, the sidecar plan, pairing, the new
 * library entry and the previews. `importer.ts` (files from the device,
 * staged and uploaded) and `from-storage.ts` (files already in storage,
 * adopted) differ only in how a file arrives and where it goes; a fix to
 * a shared step is made here, once.
 */

import { DEFAULT_RECIPE, PIPELINE_VERSION, recipeHash } from '../library/recipe';
import type { Recipe } from '../library/recipe';
import { ROLES, storageTags } from '../library/layout';
import type { AlbumId, AssetId, ImageFormat, LibrarySession, LibraryView, NewAsset, VersionId } from '../library/types';
import { problem } from '../core/problem';
import { isStorageError } from '../core/errors';
import type { FileId, StoredFile } from '../storage/types';
import { isSidecarName, matchSidecars } from '../xmp/sidecars';
import { sha256Hex } from '../storage/content-hash';
import { sha256OfBlob } from './hash';
import { inspectImage } from './inspect';
import { isRawJpegPair, PAIRED_PICTURE_FORMATS, type PairableFile } from './pairs';
import type { RenderedPreview } from './render-previews';
import type { ImageMetadata, ImportRefusal, ImportSkip, InspectedImage, ImportNote } from './types';

/** Spec 6.8: originals over 1 GB are refused in 1.0. */
export const MAX_ORIGINAL_BYTES = 1024 * 1024 * 1024;

export const PREVIEW_SIZES = { thumb: 512, screen: 2048 } as const;

/**
 * How many bytes of files an import holds in memory at once to hash and
 * inspect them; a read larger than this runs alone. A phone passes 0: one
 * file at a time.
 */
export const MAX_READ_BYTES = 150 * 1024 * 1024;

/** Up to this size a file is read whole: its facts and its hash from the one read. */
export const WHOLE_READ_MAX = MAX_READ_BYTES;

/** A larger file's facts are read from this much of its start, and its hash is streamed (hash.ts `sha256OfBlob`). */
export const HEAD_BYTES = 32 * 1024 * 1024;

/** The refusals and notes both jobs give, by code (import/types.ts). */
export const NOT_A_PHOTO: ImportRefusal = problem('not-a-photo', 'Not a supported photo format');
export const TOO_LARGE: ImportRefusal = problem('too-large', 'Larger than 1 GB');
export const LOPSY_DOCUMENT: ImportRefusal = problem('lopsy-document', 'Lopsy documents are not imported as photos');
export const PAIR_HALF: ImportSkip = problem('pair-half', 'The JPEG of a RAW+JPEG pair, left out: the import keeps only the RAW');
export const SIDECAR_UNREADABLE: ImportNote = problem('sidecar-unreadable', 'Its XMP sidecar could not be read');

export interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
}

export function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/** Thrown inside a job when Stop or Pause ends a step; never a file's failure. */
export class ImportStopped extends Error {
  constructor() {
    super('Stopped');
    this.name = 'ImportStopped';
  }
}

/** Whether `error` is the job stopping (its own signal, or a storage call it aborted), not a failure. */
export function isStopSignal(error: unknown): boolean {
  return error instanceof ImportStopped || (isStorageError(error) && error.code === 'aborted');
}

/** Work that holds `bytes` in memory, run while the held total stays within a limit (one piece always runs). */
export class ByteBudget {
  private used = 0;
  private readonly waiting: (() => void)[] = [];
  constructor(private readonly limit: number) {}

  async with<T>(bytes: number, run: () => Promise<T>): Promise<T> {
    while (this.used > 0 && this.used + bytes > this.limit) await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.used += bytes;
    try {
      return await run();
    } finally {
      this.used -= bytes;
      for (const wake of this.waiting.splice(0)) wake();
    }
  }
}

/** A file read once: its hash, its facts and where its preview lies (null facts: not a format the importer reads). */
export interface ReadFile {
  readonly sha: string;
  readonly byteSize: number;
  readonly inspected: InspectedImage | null;
}

/**
 * A file's hash, its facts and where its preview lies, read once. Up to
 * `WHOLE_READ_MAX` the file is read whole; a larger one is inspected from
 * its first `HEAD_BYTES` and hashed as a stream, so a gigabyte is never
 * held whole. Where the start is not enough to read it or to find its
 * preview (a TIFF whose directory is written after its pixels, a preview
 * stored late), the whole file is read.
 * Facts stored past the start of a large file that is read are not read
 * (a camera's metadata is at the start). The preview is a slice of
 * `content`, so nothing reads the file again for it. What is held in
 * memory is held within `budget` (none: the caller bounds it).
 */
export async function readFile(
  content: Blob,
  budget?: ByteBudget,
  limits: { readonly wholeReadMax: number; readonly headBytes: number } = { wholeReadMax: WHOLE_READ_MAX, headBytes: HEAD_BYTES },
): Promise<ReadFile> {
  const held = <T>(bytes: number, run: () => Promise<T>) => (budget ? budget.with(bytes, run) : run());
  if (content.size > limits.wholeReadMax) {
    const { headBytes } = limits;
    const inspected = await held(headBytes, async () => inspectImage(new Uint8Array(await content.slice(0, headBytes).arrayBuffer()), content));
    // Without its preview too (one stored past the start): the whole file is read, so the photo still gets one.
    if (inspected?.preview) return { sha: await sha256OfBlob(content), byteSize: content.size, inspected };
  }
  return held(content.size, async () => {
    const bytes = new Uint8Array(await content.arrayBuffer());
    return { sha: await sha256Hex(bytes), byteSize: bytes.length, inspected: inspectImage(bytes, content) };
  });
}

/** The library's photos by content hash (not deleted ones), rebuilt only when the view changes. */
export class LibraryShaIndex {
  private view: LibraryView | null = null;
  private bySha = new Map<string, AssetId>();

  constructor(private readonly session: Pick<LibrarySession, 'getView'>) {}

  find(sha: string): AssetId | null {
    const view = this.session.getView();
    if (view !== this.view) {
      this.bySha = new Map();
      for (const asset of view.assets.values()) if (!asset.deleted) this.bySha.set(asset.sha256, asset.id);
      this.view = view;
    }
    return this.bySha.get(sha.toLowerCase()) ?? null;
  }
}

/**
 * Which files of a batch are `.xmp` sidecars, each left out with its
 * reason, and which photo each applied sidecar belongs to. `names` are in
 * the batch's order; null for a file with no name yet (not looked up).
 */
export function planSidecars(
  names: readonly (string | null)[],
  applySidecars: boolean,
): { readonly skip: ReadonlyMap<number, ImportSkip>; readonly sidecarFor: ReadonlyMap<number, number> } {
  const match = matchSidecars(names.map((n) => n ?? ''));
  const skip = new Map<number, ImportSkip>();
  names.forEach((name, index) => {
    if (name === null || !isSidecarName(name)) return;
    const image = match.imageFor.get(index);
    const imageName = image === null || image === undefined ? null : (names[image] ?? null);
    if (imageName === null) skip.set(index, problem('sidecar-unmatched', 'XMP sidecar with no matching photo'));
    else if (applySidecars) skip.set(index, problem('sidecar-applied', `XMP sidecar, applied to ${imageName}`));
    else skip.set(index, problem('sidecar-not-applied', `XMP sidecar for ${imageName}, not applied`));
  });
  return { skip, sidecarFor: applySidecars ? match.sidecarFor : new Map() };
}

/** The work items with these indexes first (the RAW halves of pairs), so a JPEG never waits on a RAW queued behind it. */
export function firstThese<W extends { readonly index: number }>(works: readonly W[], first: ReadonlySet<number>): W[] {
  return [...works.filter((w) => first.has(w.index)), ...works.filter((w) => !first.has(w.index))];
}

/**
 * Whether a picture file is the JPEG (or HEIF) half of a RAW pair, once
 * the RAW it may pair with has been read: 'pair' it, 'skip' it (the import
 * keeps only the RAW), or 'none'.
 */
export async function pairWithRaw(
  self: PairableFile,
  raw: Promise<PairableFile | null> | undefined,
  rawPlusJpeg: 'both' | 'raw-only',
): Promise<'pair' | 'skip' | 'none'> {
  if (!raw || !PAIRED_PICTURE_FORMATS.has(self.format)) return 'none';
  const read = await raw;
  if (!read || !isRawJpegPair(read, self)) return 'none';
  return rawPlusJpeg === 'raw-only' ? 'skip' : 'pair';
}

export interface NewOriginal {
  readonly assetId: AssetId;
  readonly fileId: FileId;
  readonly sha: string;
  readonly fileName: string;
  readonly byteSize: number;
  readonly metadata: ImageMetadata;
  readonly importedAt: string;
  readonly importId: string;
  readonly pairedWith: AssetId | null;
  readonly recipe: Recipe | null;
  readonly keywords: readonly string[] | null;
  readonly albumId: AlbumId | null;
}

/** Adds an imported original to the library, and to the import's album when it has one. */
export function addOriginal(session: LibrarySession, original: NewOriginal): { assetId: AssetId; versionId: VersionId } {
  const { metadata } = original;
  const asset: NewAsset = {
    id: original.assetId,
    kind: 'original',
    fileId: original.fileId,
    sha256: original.sha,
    fileName: original.fileName,
    byteSize: original.byteSize,
    format: metadata.format,
    mimeType: metadata.mimeType,
    capturedAt: metadata.capturedAt,
    importedAt: original.importedAt,
    importId: original.importId,
    width: metadata.width,
    height: metadata.height,
    orientation: metadata.orientation,
    camera: metadata.camera,
    lens: metadata.lens,
    exposure: metadata.exposure,
    gps: metadata.gps,
    pairedWith: original.pairedWith,
    source: null,
    renderFileId: null,
    ...(original.recipe ? { recipe: original.recipe } : {}),
    ...(original.keywords ? { keywords: original.keywords } : {}),
  };
  const added = session.addAsset(asset);
  const albumId = original.albumId;
  if (albumId !== null) session.withoutLibraryHistory(() => session.setAlbumMember(albumId, added.assetId, true));
  return added;
}

/**
 * Stores one preview JPEG in the library's previews folder, tagged with
 * its photo: the one way a preview file is written, at import and by the
 * app's own renders (`name` says which render it is).
 */
export function storePreviewFile(
  session: Pick<LibrarySession, 'adapter' | 'layout' | 'libraryId'>,
  assetId: AssetId,
  name: string,
  blob: Blob,
  options?: { readonly signal?: AbortSignal },
): Promise<StoredFile> {
  return session.adapter.createFile(
    {
      parentId: session.layout.previewsId,
      name,
      mimeType: blob.type || 'image/jpeg',
      properties: storageTags(session.libraryId, ROLES.preview, { 'lp.asset': assetId }),
    },
    blob,
    options?.signal ? { signal: options.signal } : undefined,
  );
}

/**
 * Previews are made from the camera's JPEG, not from the recipe, so they
 * carry the default recipe's hash: a preset applied at import then shows
 * them as stale until the engine renders the edit. They stand in for the
 * default recipe on this build's pipeline, so they record it: a later
 * pipeline renders them again, as it does every preview made before it.
 */
const IMPORT_PREVIEW_HASH = recipeHash(DEFAULT_RECIPE);

/** Stores one of an imported photo's previews and points its version at it. */
export async function storeImportPreview(
  session: LibrarySession,
  assetId: AssetId,
  versionId: VersionId,
  size: 'thumb' | 'screen',
  preview: RenderedPreview,
  options?: { readonly signal?: AbortSignal },
): Promise<void> {
  const stored = await storePreviewFile(session, assetId, `${assetId}.${versionId}.${PREVIEW_SIZES[size]}.jpg`, preview.blob, options);
  session.setPreviews(versionId, {
    [size]: { fileId: stored.id, recipeHash: IMPORT_PREVIEW_HASH, pipeline: PIPELINE_VERSION, width: preview.width, height: preview.height },
  });
}

/** The format a picture file says it is, for pairing: what the importer read of it. */
export function pairable(index: number, name: string, metadata: { readonly format: ImageFormat; readonly capturedAt: string | null }): PairableFile {
  return { id: String(index), name, format: metadata.format, capturedAt: metadata.capturedAt };
}
