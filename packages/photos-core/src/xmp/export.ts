/**
 * Sidecars for people moving to other software: one `.xmp` per photo,
 * named `<base name>.xmp`, where other editors look for it, or
 * `<file name>.xmp` when two photos share a base name (a RAW+JPEG pair).
 *
 * Linear in the number of photos: names are chosen against one set held
 * for the job, the work yields to the page every few hundred photos, and
 * a download of more than `SIDECAR_ZIP_ABOVE` goes into one zip as each
 * sidecar is made, never held as loose files.
 */

import { listCameraProfiles } from '../library/camera-profiles';
import { TakenNames } from '../storage/folders';
import type { Asset, AssetId, LibrarySession } from '../library/types';
import type { FileId } from '../storage/types';
import { problem, type Problem } from '../core/problem';
import { blobPartsSink, createZipWriter, type ZipSink } from '../export/zip';
import type { KelvinScale } from './crs-mapping';
import { writeXmp } from './write';
import { ROLES, storageTags } from '../library/layout';
import { messageOf } from '../core/message-of';

export type SidecarDestination =
  | { readonly kind: 'folder'; readonly folderId: FileId }
  /** Handed back: as files up to `SIDECAR_ZIP_ABOVE`, else in one zip (into `zipSink` when given). */
  | { readonly kind: 'download'; readonly zipName?: string };

/** A download of more sidecars than this is one zip. */
export const SIDECAR_ZIP_ABOVE = 20;

/** The work yields to the page after this many photos. */
const YIELD_EVERY = 200;

export interface SidecarExportOptions {
  /** A RAW photo's Kelvin scale, to write its custom white balance in Kelvin; without one it is written As Shot. */
  readonly kelvinScaleFor?: (asset: Asset) => KelvinScale | null;
  /** Where a download's zip is written as it is made; without it the zip is kept in memory and returned. */
  readonly zipSink?: ZipSink;
  readonly signal?: AbortSignal;
  readonly now?: () => Date;
}

export type SidecarErrorCode = 'not-found' | 'error';

export interface SidecarExportResult {
  /** Sidecars written to the folder (`fileId`), or handed back as files (`blob`); empty when they went into the zip. */
  readonly files: readonly { readonly assetId: AssetId; readonly name: string; readonly blob: Blob | null; readonly fileId: FileId | null }[];
  /** A download of more than `SIDECAR_ZIP_ABOVE`: the zip, when it was kept in memory; null when it went to `zipSink`. */
  readonly zip: { readonly name: string; readonly blob: Blob } | null;
  /** How many sidecars went into the zip. */
  readonly zipEntries: number;
  readonly errors: readonly { readonly assetId: AssetId; readonly error: Problem<SidecarErrorCode> }[];
}

function stem(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

const yieldToPage = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export async function exportSidecars(
  session: Pick<LibrarySession, 'getView' | 'adapter' | 'libraryId'>,
  assetIds: readonly AssetId[],
  destination: SidecarDestination,
  options: SidecarExportOptions = {},
): Promise<SidecarExportResult> {
  const view = session.getView();
  const files: { assetId: AssetId; name: string; blob: Blob | null; fileId: FileId | null }[] = [];
  const errors: { assetId: AssetId; error: Problem<SidecarErrorCode> }[] = [];
  const assets = assetIds.map((id) => view.assets.get(id));
  const baseCount = new Map<string, number>();
  for (const a of assets) if (a) baseCount.set(stem(a.fileName).toLowerCase(), (baseCount.get(stem(a.fileName).toLowerCase()) ?? 0) + 1);

  // Camera profiles the user added go out by name (crs:CameraProfile).
  const profileNames = new Map((await listCameraProfiles(session.adapter, session.libraryId).catch(() => [])).map((p) => [p.id, p.name] as const));
  const taken = new TakenNames(destination.kind === 'folder' ? (await session.adapter.listChildren(destination.folderId)).map((c) => c.name) : []);
  const zips = destination.kind === 'download' && assetIds.length > SIDECAR_ZIP_ABOVE;
  const kept = zips && !options.zipSink ? blobPartsSink() : null;
  const zip = zips ? createZipWriter(options.zipSink ?? kept?.sink ?? blobPartsSink().sink) : null;
  let zipEntries = 0;
  const now = options.now ?? (() => new Date());

  for (const [i, id] of assetIds.entries()) {
    if (options.signal?.aborted) break;
    if (i > 0 && i % YIELD_EVERY === 0) await yieldToPage();
    const asset = assets[i];
    if (!asset || asset.deleted) {
      errors.push({ assetId: id, error: problem('not-found', 'Photo not in the library') });
      continue;
    }
    const shared = (baseCount.get(stem(asset.fileName).toLowerCase()) ?? 0) > 1;
    const name = taken.take(`${shared ? asset.fileName : stem(asset.fileName)}.xmp`);
    const version = view.versions.get(asset.primaryVersionId) ?? null;
    const cameraProfileName = version ? (profileNames.get(version.recipe.profile.id) ?? null) : null;
    const kelvinScale = options.kelvinScaleFor?.(asset) ?? null;
    const blob = new Blob([writeXmp(asset, version, { cameraProfileName, kelvinScale })], { type: 'application/rdf+xml' });
    try {
      if (zip) {
        await zip.add({ name, blob, modified: now() });
        zipEntries++;
      } else if (destination.kind === 'download') {
        files.push({ assetId: id, name, blob, fileId: null });
      } else {
        const stored = await session.adapter.createFile(
          {
            parentId: destination.folderId,
            name,
            mimeType: 'application/rdf+xml',
            properties: storageTags(session.libraryId, ROLES.sidecar, { 'lp.asset': id }),
          },
          blob,
          options.signal ? { signal: options.signal } : undefined,
        );
        files.push({ assetId: id, name, blob: null, fileId: stored.id });
      }
    } catch (error) {
      errors.push({ assetId: id, error: problem('error', messageOf(error)) });
      // A zip that could not take one sidecar is broken: nothing more goes into it.
      if (zip) break;
    }
  }
  let keptZip: { name: string; blob: Blob } | null = null;
  if (zip && zipEntries > 0 && errors.every((e) => e.error.code !== 'error')) {
    await zip.finish();
    if (kept) {
      const zipName = destination.kind === 'download' ? (destination.zipName ?? 'XMP sidecars.zip') : 'XMP sidecars.zip';
      keptZip = { name: zipName, blob: kept.toBlob() };
    }
  }
  return { files, zip: keptZip, zipEntries, errors };
}
