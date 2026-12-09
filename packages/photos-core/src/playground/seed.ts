/**
 * Puts the manifest's photos into the playground's library, and keeps it
 * in step with a new manifest: a photo new to it is added (with its two
 * previews from the site), and one no longer in it is taken out. A photo
 * the visitor deleted stays deleted, and every change the visitor made to
 * the others stays. None of it is an undo step.
 */

import { readId } from '../core/id';
import { addOriginal } from '../import/pipeline';
import { newId } from '../library/ids';
import { DEFAULT_RECIPE, PIPELINE_VERSION, recipeHash } from '../library/recipe';
import type { AssetId, LibrarySession, PreviewRef, VersionId } from '../library/types';
import type { FileId } from '../storage/types';
import type { RemoteFile } from '../storage/playground-adapter';
import type { PlaygroundManifest, PlaygroundPhoto, PlaygroundPreview } from './manifest';

/** What every playground photo's import is called: one import, the set. */
export const PLAYGROUND_IMPORT_ID = 'playground';

const PREFIX = 'playground:';

/** The storage ids of a photo's three files on the site. */
export function playgroundFileIds(photo: Pick<PlaygroundPhoto, 'id'>): { readonly original: FileId; readonly thumb: FileId; readonly screen: FileId } {
  return {
    original: readId(`${PREFIX}${photo.id}:original`),
    thumb: readId(`${PREFIX}${photo.id}:thumb`),
    screen: readId(`${PREFIX}${photo.id}:screen`),
  };
}

/** Whether `fileId` is one of the site's files rather than one the library wrote. */
export function isPlaygroundFileId(fileId: string): boolean {
  return fileId.startsWith(PREFIX);
}

/** Every file of the manifest, for the adapter. */
export function remoteFilesOf(manifest: PlaygroundManifest): RemoteFile[] {
  return manifest.photos.flatMap((photo) => {
    const ids = playgroundFileIds(photo);
    const jpeg = (id: FileId, size: PlaygroundPreview, name: string): RemoteFile => ({
      id,
      name,
      url: size.url,
      size: size.byteSize,
      mimeType: 'image/jpeg',
      sha256: null,
    });
    return [
      { id: ids.original, name: photo.fileName, url: photo.original, size: photo.byteSize, mimeType: photo.mimeType, sha256: photo.sha256 },
      jpeg(ids.thumb, photo.thumb, `${photo.id}.thumb.jpg`),
      jpeg(ids.screen, photo.screen, `${photo.id}.screen.jpg`),
    ];
  });
}

export interface SeedResult {
  readonly added: number;
  readonly removed: number;
}

/**
 * Brings the library in step with `manifest`. "Date added" is the
 * manifest's order, newest first, so the library ordered by it shows the
 * photos in the order they were chosen; a photo a new set adds to a
 * browser that holds the old one is placed a millisecond after the photo
 * before it in the set, so it takes its place in that order too.
 */
export function seedPlayground(session: LibrarySession, manifest: PlaygroundManifest, now: number = Date.now()): SeedResult {
  const view = session.getView();
  const byFile = new Map<string, { readonly id: AssetId; readonly deleted: boolean; readonly importedAt: string }>();
  for (const asset of view.assets.values()) byFile.set(asset.fileId, asset);
  const listed = new Set(manifest.photos.map((photo) => playgroundFileIds(photo).original as string));
  // The previews stand in for the photo as it opens, as an import's do (pipeline.ts `storeImportPreview`).
  const hash = recipeHash(DEFAULT_RECIPE);
  const ref = (fileId: FileId, size: PlaygroundPreview): PreviewRef => ({ fileId, recipeHash: hash, pipeline: PIPELINE_VERSION, width: size.width, height: size.height });
  let added = 0;
  const gone: AssetId[] = [];
  session.withoutLibraryHistory(() => {
    // The time of the photo before this one in the set, to place a photo new to a browser's set just after it.
    let before: number | null = null;
    manifest.photos.forEach((photo, index) => {
      const ids = playgroundFileIds(photo);
      const kept = byFile.get(ids.original);
      if (kept) {
        before = Date.parse(kept.importedAt);
        return;
      }
      const time: number = before === null ? now - index * 1000 : before - 1;
      // A run of new photos after a kept one follows it a millisecond apart; a set new to this browser keeps its seconds.
      if (before !== null) before = time;
      const importedAt = new Date(time).toISOString();
      const { versionId } = addOriginal(session, {
        assetId: newId(now),
        fileId: ids.original,
        sha: photo.sha256,
        fileName: photo.fileName,
        byteSize: photo.byteSize,
        metadata: {
          format: photo.format,
          mimeType: photo.mimeType,
          width: photo.width,
          height: photo.height,
          orientation: photo.orientation,
          capturedAt: photo.capturedAt,
          camera: photo.camera,
          lens: photo.lens,
          exposure: photo.exposure,
          gps: null,
        },
        importedAt,
        importId: PLAYGROUND_IMPORT_ID,
        pairedWith: null,
        recipe: null,
        keywords: null,
        albumId: null,
      });
      session.setPreviews(versionId, { thumb: ref(ids.thumb, photo.thumb), screen: ref(ids.screen, photo.screen) });
      added += 1;
    });
    for (const asset of view.assets.values()) {
      if (!asset.deleted && isPlaygroundFileId(asset.fileId) && !listed.has(asset.fileId)) gone.push(asset.id);
    }
    if (gone.length > 0) session.deleteAssets(gone);
  });
  return { added, removed: gone.length };
}

/** The library's photo for the manifest's photo `id`, if it has one that is not deleted. */
export function playgroundAsset(session: Pick<LibrarySession, 'getView'>, photoId: string): { readonly assetId: AssetId; readonly versionId: VersionId } | null {
  const original = playgroundFileIds({ id: photoId }).original;
  for (const asset of session.getView().assets.values()) {
    if (asset.fileId === original && !asset.deleted) return { assetId: asset.id, versionId: asset.primaryVersionId };
  }
  return null;
}
