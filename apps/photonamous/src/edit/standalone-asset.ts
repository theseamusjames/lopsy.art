/**
 * Builds the library records the Edit view needs for a photo that has no
 * library: a file opened in the development harness, or a layer Lopsy sent
 * to grade (GradeScreen).
 */

import { DEFAULT_RECIPE, type Recipe } from '@lopsy/photos-core/library/recipe';
import type { Asset, AssetId, ImageFormat, PreviewRef, Version, VersionId } from '@lopsy/photos-core/library/types';
import type { FileId } from '@lopsy/photos-core/storage/types';
import { formatFromFileName, formatFromMimeType } from '@lopsy/photos-core/library/formats';
import { readId } from '@lopsy/photos-core/core/id';

export function formatOf(fileName: string, mimeType: string): ImageFormat | null {
  const format = formatFromFileName(fileName) ?? formatFromMimeType(mimeType);
  return format === 'lopsy' ? null : format;
}

/**
 * `?iso=N` in the URL of a development build: every photo the harness opens
 * says it was taken at ISO N (its asset's `exposure`), as an imported photo's
 * EXIF would, so an e2e test reaches a RAW's sharpening and noise-reduction
 * defaults for that ISO (photos-core `detail-defaults.ts`). Without it the
 * harness's photos have no exposure, which a RAW takes as its lowest row.
 * Null outside a development build, without the query, or for a value that
 * is not a positive number.
 */
export function harnessIsoFrom(search: string, isDevelopment: boolean): number | null {
  if (!isDevelopment) return null;
  const value = Number(new URLSearchParams(search).get('iso') ?? '');
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** `iso` is the photo's ISO (`harnessIsoFrom`), or null when the file's is not known. */
export function harnessAsset(id: AssetId, fileName: string, byteSize: number, format: ImageFormat, mimeType: string, iso: number | null = null): Asset {
  return {
    id,
    kind: 'original',
    fileId: readId<FileId>(id),
    sha256: '',
    fileName,
    byteSize,
    format,
    mimeType,
    capturedAt: null,
    importedAt: new Date(0).toISOString(),
    importId: 'harness',
    width: null,
    height: null,
    orientation: 1,
    camera: null,
    lens: null,
    exposure: iso === null ? null : { iso, shutter: null, aperture: null, focalLength: null },
    gps: null,
    pairedWith: null,
    source: null,
    renderFileId: null,
    rating: 0,
    label: null,
    setAside: false,
    title: '',
    caption: '',
    keywords: [],
    primaryVersionId: readId<VersionId>(`${id}-v1`),
    deleted: false,
  };
}

export function harnessVersion(
  asset: Asset,
  recipe: Recipe = DEFAULT_RECIPE,
  previews: { thumb: PreviewRef | null; screen: PreviewRef | null } = { thumb: null, screen: null },
): Version {
  return {
    id: asset.primaryVersionId,
    assetId: asset.id,
    name: 'Original',
    recipe,
    createdAt: new Date(0).toISOString(),
    thumb: previews.thumb,
    screen: previews.screen,
    deleted: false,
  };
}
