/**
 * Stores a save that came back from Lopsy (spec 5.6, 6.6, 6.12): the
 * `.lopsy` and its flattened 16-bit PNG go into `Lopsy documents/`, and the
 * library gains a document asset, or the document the save came from is
 * updated in place.
 *
 * - A save whose source names a document of this library updates that
 *   document's two files, provided the `.lopsy` is still at the revision
 *   Lopsy started from. If it moved on (another device saved meanwhile),
 *   the save becomes a copy, "<name> 2", so neither edit is lost. A save
 *   naming a document without a base revision is a copy too.
 * - Any other save becomes a new document, in the source photo's stack
 *   when it has one.
 *
 * A save lands whole or not at all where it can: a new document whose
 * render or library entry cannot be made has its files trashed again. An
 * update writes the `.lopsy` first; once that has landed the save has
 * succeeded, and a render that still cannot be written after
 * `renderRetryDelaysMs` leaves the document saved with a stale render
 * (`isRenderStale`), which the next save rewrites. Previews are caches: a
 * failure to make them never fails a save.
 */

import type { ReceivedSave } from '@lopsy/handoff/photos';
import type { HandoffSource } from '@lopsy/handoff/messages';
import type { PreviewRenderer } from '@lopsy/photos-core/import/types';
import type { Asset, AssetId, LibrarySession, VersionId } from '@lopsy/photos-core/library/types';
import type { PhotosLibrarySession } from '@lopsy/photos-core/library/session';
import type { FileId, StoredFile } from '@lopsy/photos-core/storage/types';
import { sha256Hex } from '@lopsy/photos-core/import/hash';
import { newId } from '@lopsy/photos-core/library/ids';
import { DEFAULT_RECIPE, PIPELINE_VERSION, recipeHash } from '@lopsy/photos-core/library/recipe';

export const LOPSY_MIME_TYPE = 'application/x-lopsy';
export const PREVIEW_SIZES = { thumb: 512, screen: 2048 } as const;

export interface StoreLopsySaveOptions {
  readonly previewRenderer: PreviewRenderer;
  readonly now?: () => Date;
  /** The waits before each retry of an update's render alone. Default 1 s, then 3 s. */
  readonly renderRetryDelaysMs?: readonly number[];
}

const RENDER_RETRY_DELAYS_MS: readonly number[] = [1000, 3000];

export interface StoredLopsySave {
  /** The `.lopsy` file's revision after the save: Lopsy's next baseRevision. */
  readonly revision: string;
  /** The document asset the save is stored as. */
  readonly documentId: AssetId;
  /** How it was stored. */
  readonly outcome: 'created' | 'updated' | 'copied';
  /** The `.lopsy` file's name in `Lopsy documents/`. */
  readonly fileName: string;
  /** True when the document was saved but its render (the `.png` beside it) could not be updated: it shows the save before. */
  readonly isRenderStale?: boolean;
}

/** Width and height from a PNG's IHDR, or null when the bytes are not a PNG. */
export function pngSize(bytes: ArrayBuffer): { width: number; height: number } | null {
  if (bytes.byteLength < 24) return null;
  const view = new DataView(bytes);
  const isPng = view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a;
  const isIhdr = view.getUint32(12) === 0x49484452;
  if (!isPng || !isIhdr) return null;
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/** A file name stem safe on Drive and on disk. */
export function documentStem(name: string): string {
  const printable = Array.from(name, (c) => (c.charCodeAt(0) < 0x20 ? ' ' : c)).join('');
  const cleaned = printable
    .replace(/\.lopsy$/i, '')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 120) || 'Untitled';
}

/** `<stem>`, `<stem> 2`, `<stem> 3`… whichever has no `.lopsy` in `taken` (case-insensitive). */
export function freeStem(taken: Iterable<string>, stem: string): string {
  const names = new Set<string>();
  for (const n of taken) names.add(n.toLowerCase());
  const isFree = (s: string) => !names.has(`${s}.lopsy`.toLowerCase()) && !names.has(`${s}.png`.toLowerCase());
  if (isFree(stem)) return stem;
  for (let i = 2; ; i++) {
    const candidate = `${stem} ${i}`;
    if (isFree(candidate)) return candidate;
  }
}

function tags(session: LibrarySession, role: 'document' | 'render', assetId: AssetId): Record<string, string> {
  return { 'lp.lib': session.libraryId, 'lp.role': role, 'lp.asset': assetId };
}

/** The library document the save names, when it is one of this library's live documents. */
function targetDocument(session: LibrarySession, source: HandoffSource | undefined): Asset | null {
  if (!source?.documentId || source.libraryId !== session.libraryId) return null;
  const asset = session.getView().assets.get(source.documentId);
  if (!asset || asset.deleted || asset.kind !== 'document') return null;
  return asset;
}

/** The source photo and the version and recipe hash the document was made from, when the save came from a photo in this library. */
function sourcePhoto(session: LibrarySession, source: HandoffSource | undefined): { asset: Asset; versionId: string; recipeHash: string } | null {
  if (!source || source.libraryId !== session.libraryId || source.assetId === undefined) return null;
  const asset = session.getView().assets.get(source.assetId);
  return asset && !asset.deleted ? { asset, versionId: source.versionId, recipeHash: source.recipeHash } : null;
}

async function renderPreviews(
  session: LibrarySession,
  options: StoreLopsySaveOptions,
  assetId: AssetId,
  versionId: VersionId,
  png: Blob,
): Promise<void> {
  // The render as Lopsy saved it is the document with no edits: the previews say so, so that a version with
  // edits of its own is re-rendered with them in the background rather than showing the bare render.
  const hash = recipeHash(DEFAULT_RECIPE);
  const unused: FileId[] = [];
  for (const size of ['screen', 'thumb'] as const) {
    const before = session.getView().versions.get(versionId)?.[size]?.fileId ?? null;
    const rendered = await options.previewRenderer.render(png, PREVIEW_SIZES[size], 1);
    const stored = await session.adapter.createFile(
      {
        parentId: session.layout.previewsId,
        name: `${assetId}.${versionId}.${PREVIEW_SIZES[size]}.jpg`,
        mimeType: rendered.blob.type || 'image/jpeg',
        properties: { 'lp.lib': session.libraryId, 'lp.role': 'preview', 'lp.asset': assetId },
      },
      rendered.blob,
    );
    session.setPreview(versionId, size, {
      fileId: stored.id,
      recipeHash: hash,
      pipeline: PIPELINE_VERSION,
      width: rendered.width,
      height: rendered.height,
    });
    // Trash only what nothing points at any more (the rule app/real/edit-previews.ts
    // follows): the old file once the version shows the new one; else the new
    // file, which the session did not take (the recipe moved on meanwhile).
    const after = session.getView().versions.get(versionId)?.[size]?.fileId ?? null;
    if (after === stored.id) {
      if (before && before !== stored.id) unused.push(before);
    } else {
      unused.push(stored.id);
    }
  }
  // Previews are only caches; a failure to trash one is harmless.
  for (const id of unused) await session.adapter.trash(id).catch(() => {});
}

/** `renderPreviews`, whose failure is only logged: the document is saved, and previews are caches. */
async function tryRenderPreviews(...args: Parameters<typeof renderPreviews>): Promise<void> {
  try {
    await renderPreviews(...args);
  } catch (err) {
    console.warn('Photonamous: the previews of a document saved from Lopsy could not be made', err);
  }
}

/** Trashes files a save made before it failed; one that cannot be trashed is only logged. */
async function trashLeftovers(session: LibrarySession, ids: readonly FileId[]): Promise<void> {
  for (const id of ids) {
    await session.adapter.trash(id).catch((err: unknown) => console.warn('Photonamous: a file of a failed save could not be trashed', id, err));
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function createDocument(
  session: LibrarySession,
  save: ReceivedSave,
  options: StoreLopsySaveOptions,
  stem: string,
  source: HandoffSource | undefined,
): Promise<{ assetId: AssetId; lopsyFile: StoredFile }> {
  const now = options.now ?? (() => new Date());
  const assetId = newId(now().getTime());
  const lopsyBlob = new Blob([save.lopsy], { type: LOPSY_MIME_TYPE });
  const renderBlob = new Blob([save.render], { type: 'image/png' });
  const sha256 = await sha256Hex(save.lopsy);
  const lopsyFile = await session.adapter.createFile(
    { parentId: session.layout.documentsId, name: `${stem}.lopsy`, mimeType: LOPSY_MIME_TYPE, properties: { ...tags(session, 'document', assetId), 'lp.sha': sha256 } },
    lopsyBlob,
  );
  let renderFile: StoredFile;
  try {
    renderFile = await session.adapter.createFile(
      { parentId: session.layout.documentsId, name: `${stem}.png`, mimeType: 'image/png', properties: tags(session, 'render', assetId) },
      renderBlob,
    );
  } catch (err) {
    // No half a document: the .lopsy alone would sit in Lopsy documents/ with no library entry.
    await trashLeftovers(session, [lopsyFile.id]);
    throw err;
  }
  const from = sourcePhoto(session, source);
  const photo = from?.asset ?? null;
  const size = pngSize(save.render);
  let versionId: VersionId;
  try {
    ({ versionId } = session.addAsset({
      id: assetId,
      kind: 'document',
      fileId: lopsyFile.id,
      sha256,
      fileName: lopsyFile.name,
      byteSize: save.lopsy.byteLength,
      format: 'lopsy',
      mimeType: LOPSY_MIME_TYPE,
      capturedAt: photo?.capturedAt ?? null,
      importedAt: now().toISOString(),
      // Grouped with the photo it came from, so a "recent imports" view still shows the photo beside it.
      importId: photo?.importId ?? `lopsy-${save.id}`,
      width: size?.width ?? null,
      height: size?.height ?? null,
      orientation: 1,
      camera: photo?.camera ?? null,
      lens: photo?.lens ?? null,
      exposure: photo?.exposure ?? null,
      gps: photo?.gps ?? null,
      pairedWith: null,
      source: from ? { assetId: from.asset.id, versionId: from.versionId, recipeHash: from.recipeHash } : null,
      renderFileId: renderFile.id,
      marks: { title: save.name },
    }));
  } catch (err) {
    // The session refused the entry (its lock was lost, it is read-only): the files would be orphans.
    await trashLeftovers(session, [lopsyFile.id, renderFile.id]);
    throw err;
  }
  await tryRenderPreviews(session, options, assetId, versionId, renderBlob);
  return { assetId, lopsyFile };
}

/** The facts an in-place save changes. */
export interface DocumentFacts {
  readonly sha256: string;
  readonly byteSize: number;
  readonly width: number | null;
  readonly height: number | null;
}

/**
 * photos-core's session has `setAssetFacts`; the development backend's
 * session does not, and there the document keeps its first facts.
 */
type SessionWithFacts = LibrarySession & Partial<Pick<PhotosLibrarySession, 'setAssetFacts'>>;

function recordFacts(session: LibrarySession, assetId: AssetId, facts: DocumentFacts): void {
  // The originals cache keys on sha256, so a document updated in place must record its new hash.
  (session as SessionWithFacts).setAssetFacts?.(assetId, facts);
}

/**
 * Writes an updated document's render, retrying it alone after each of
 * `delays`. False when it still could not be written.
 */
async function updateRender(session: LibrarySession, renderFileId: FileId, render: Blob, delays: readonly number[]): Promise<boolean> {
  for (let attempt = 0; ; attempt++) {
    try {
      await session.adapter.updateContent(renderFileId, render);
      return true;
    } catch (err) {
      const delay = delays[attempt];
      if (delay === undefined) {
        console.warn('Photonamous: the render of a document saved from Lopsy could not be updated', err);
        return false;
      }
      await wait(delay);
    }
  }
}

async function updateDocument(
  session: LibrarySession,
  document: Asset,
  save: ReceivedSave,
  options: StoreLopsySaveOptions,
): Promise<{ lopsyFile: StoredFile; isRenderStale: boolean }> {
  const renderBlob = new Blob([save.render], { type: 'image/png' });
  const sha256 = await sha256Hex(save.lopsy);
  const size = pngSize(save.render);
  // The facts are recorded before the bytes change, so a session that refuses
  // writes (its lock was lost, it is read-only) fails the save while the file
  // still matches the facts it has. If the write then fails, they are put back.
  recordFacts(session, document.id, {
    sha256,
    byteSize: save.lopsy.byteLength,
    width: size?.width ?? null,
    height: size?.height ?? null,
  });
  let lopsyFile: StoredFile;
  try {
    lopsyFile = await session.adapter.updateContent(document.fileId, new Blob([save.lopsy], { type: LOPSY_MIME_TYPE }));
  } catch (err) {
    recordFacts(session, document.id, { sha256: document.sha256, byteSize: document.byteSize, width: document.width, height: document.height });
    throw err;
  }
  // The document has landed: from here on the save succeeds, whatever happens to its render.
  const isRendered = document.renderFileId
    ? await updateRender(session, document.renderFileId, renderBlob, options.renderRetryDelaysMs ?? RENDER_RETRY_DELAYS_MS)
    : true;
  await tryRenderPreviews(session, options, document.id, document.primaryVersionId, renderBlob);
  return { lopsyFile, isRenderStale: !isRendered };
}

/**
 * Stores one save from Lopsy and returns what `photos:saved` reports.
 * Throws when storage fails; the handoff turns that into an error answer.
 */
export async function storeLopsySave(
  session: LibrarySession,
  save: ReceivedSave,
  options: StoreLopsySaveOptions,
): Promise<StoredLopsySave> {
  const document = targetDocument(session, save.source);
  if (document) {
    const current = await session.adapter.getFile(document.fileId);
    // A save that names a document must say which revision it started from;
    // without one there is no way to tell it is not stale, so it becomes a copy.
    const isCurrent = current !== null && !current.trashed && save.baseRevision !== undefined && save.baseRevision === current.revision;
    if (isCurrent) {
      const { lopsyFile, isRenderStale } = await updateDocument(session, document, save, options);
      return { revision: lopsyFile.revision, documentId: document.id, outcome: 'updated', fileName: lopsyFile.name, ...(isRenderStale ? { isRenderStale } : {}) };
    }
  }

  const taken = (await session.adapter.listChildren(session.layout.documentsId)).filter((f) => !f.trashed).map((f) => f.name);
  const stem = freeStem(taken, documentStem(save.name));
  const { assetId, lopsyFile } = await createDocument(session, save, options, stem, save.source);
  return { revision: lopsyFile.revision, documentId: assetId, outcome: document ? 'copied' : 'created', fileName: lopsyFile.name };
}
