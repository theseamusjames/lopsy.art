/** Builds the library records the Edit view needs for a file opened in the harness. */

import { DEFAULT_RECIPE, type Recipe } from '@lopsy/photos-core/library/recipe';
import type { Asset, ImageFormat, PreviewRef, Version } from '@lopsy/photos-core/library/types';

const BY_EXTENSION: Readonly<Record<string, ImageFormat>> = {
  raf: 'raf',
  dng: 'dng',
  arw: 'arw',
  cr2: 'cr2',
  nef: 'nef',
  jpg: 'jpeg',
  jpeg: 'jpeg',
  png: 'png',
  webp: 'webp',
  avif: 'avif',
  heic: 'heic',
  heif: 'heic',
  hif: 'heic',
  jxl: 'jxl',
};

const BY_MIME: Readonly<Record<string, ImageFormat>> = {
  'image/jpeg': 'jpeg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/heic': 'heic',
  'image/heif': 'heic',
  'image/jxl': 'jxl',
  'image/x-fuji-raf': 'raf',
  'image/x-adobe-dng': 'dng',
  'image/x-sony-arw': 'arw',
  'image/x-canon-cr2': 'cr2',
  'image/x-nikon-nef': 'nef',
};

export function formatOf(fileName: string, mimeType: string): ImageFormat | null {
  const ext = fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase();
  return BY_EXTENSION[ext] ?? BY_MIME[mimeType] ?? null;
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
export function harnessAsset(id: string, fileName: string, byteSize: number, format: ImageFormat, mimeType: string, iso: number | null = null): Asset {
  return {
    id,
    kind: 'original',
    fileId: id,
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
    primaryVersionId: `${id}-v1`,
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
