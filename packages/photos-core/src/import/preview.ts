/**
 * The preview a file carries: RAF's embedded JPEG, a DNG's, ARW's, CR2's
 * or NEF's largest JPEG preview, or the file itself for JPEG, PNG and WebP.
 * For AVIF, HEIC/HEIF and JPEG XL it is the file itself, decoded by the
 * browser where it can (every browser decodes AVIF; HEIC and JPEG XL only
 * some), with the JPEG a HEIF file holds, if any, as the fallback: a
 * thumbnail item coded as JPEG, or the EXIF's thumbnail.
 *
 * `EmbeddedPreview.orientation` is relative to a browser decode, which
 * applies the preview's own EXIF orientation (`<img>` and
 * `createImageBitmap`'s default 'from-image' both do). A RAF's JPEG carries
 * the camera's orientation tag, so nothing is left to apply; a DNG's or an
 * ARW's preview usually has no EXIF, so IFD0's orientation is left to
 * apply.
 */

import type { ImageFormat } from '../library/types';
import { readRafHeader, scanJpeg, scanPng, scanWebp } from './containers';
import { MIME_TYPES } from './detect-format';
import { readExifAt, swapsAxes } from './exif';
import { readHeif } from './heif';
import { readJxl } from './jxl';
import { normalizeOrientation, remainingOrientation } from '../library/orientation';
import { findTiffPreview, jpegSliceIsDecodable, withinFile, type Slice } from './tiff-preview';
import type { EmbeddedPreview } from './types';

/**
 * `bytes[slice]` as a Blob: a slice of `source` where there is one, so
 * nothing is copied. `bytes` are the file `source`, or its start (a large
 * file is inspected from its first bytes, pipeline.ts `readFile`).
 */
function sliceBlob(bytes: Uint8Array, slice: Slice, type: string, source?: Blob): Blob {
  if (source && source.size >= bytes.length && slice.end <= bytes.length) return source.slice(slice.start, slice.end, type);
  return new Blob([bytes.slice(slice.start, slice.end)], { type });
}

/** A JPEG preview held in `bytes[slice]`, with its own orientation accounted for. */
function jpegPreview(bytes: Uint8Array, slice: Slice, wanted: number, blob: Blob): EmbeddedPreview {
  const info = scanJpeg(bytes, slice.start, slice.end);
  const own = normalizeOrientation(readExifAt(bytes, info.exifBase).orientation);
  const swap = swapsAxes(own);
  return {
    blob,
    width: swap ? info.height : info.width,
    height: swap ? info.width : info.height,
    orientation: remainingOrientation(wanted, own),
  };
}

/** A preview the browser decodes with `own` orientation applied, of stored size `width` x `height`. */
function decodedPreview(blob: Blob, width: number | null, height: number | null, own: number, wanted: number): EmbeddedPreview {
  const swap = swapsAxes(own);
  return { blob, width: swap ? height : width, height: swap ? width : height, orientation: remainingOrientation(wanted, own) };
}

/**
 * A JPEG a HEIF file holds (heif.ts `jpeg`), else its EXIF's thumbnail
 * (IFD1). Both are taken to be stored as the primary picture is, before
 * its rotation, so the photo's whole orientation is left to apply.
 */
function heifJpeg(jpeg: Uint8Array | null, exif: Uint8Array | null, wanted: number): EmbeddedPreview | null {
  if (jpeg && jpegSliceIsDecodable(jpeg, { start: 0, end: jpeg.length })) {
    return jpegPreview(jpeg, { start: 0, end: jpeg.length }, wanted, new Blob([jpeg.slice()], { type: 'image/jpeg' }));
  }
  const thumb = exif ? findTiffPreview(exif) : null;
  return exif && thumb ? jpegPreview(exif, thumb, wanted, sliceBlob(exif, thumb, 'image/jpeg')) : null;
}

/**
 * The preview for a file of `format`. `orientation` is the photo's
 * orientation (from `readMetadata`). `source` is the file itself, used
 * instead of copying `bytes` when the preview is the whole file, or a
 * slice of it (`Blob.slice`, which copies nothing).
 */
export function extractPreview(
  bytes: Uint8Array,
  format: ImageFormat,
  orientation: number,
  source?: Blob,
): EmbeddedPreview | null {
  const wanted = normalizeOrientation(orientation);
  const whole = (type: string) => source ?? new Blob([bytes.slice()], { type });
  switch (format) {
    case 'jpeg':
      return jpegPreview(bytes, { start: 0, end: bytes.length }, wanted, whole('image/jpeg'));
    case 'png':
    case 'webp': {
      const info = format === 'png' ? scanPng(bytes) : scanWebp(bytes);
      const own = normalizeOrientation(readExifAt(bytes, info.exifBase).orientation);
      const swap = swapsAxes(own);
      return {
        blob: whole(format === 'png' ? 'image/png' : 'image/webp'),
        width: swap ? info.height : info.width,
        height: swap ? info.width : info.height,
        orientation: remainingOrientation(wanted, own),
      };
    }
    case 'raf': {
      const header = readRafHeader(bytes);
      if (!header) return null;
      const slice = withinFile(bytes, header.jpegOffset, header.jpegLength);
      if (!slice || !jpegSliceIsDecodable(bytes, slice)) return null;
      return jpegPreview(bytes, slice, wanted, sliceBlob(bytes, slice, 'image/jpeg', source));
    }
    case 'dng':
    case 'arw':
    case 'cr2':
    case 'nef': {
      const slice = findTiffPreview(bytes);
      return slice ? jpegPreview(bytes, slice, wanted, sliceBlob(bytes, slice, 'image/jpeg', source)) : null;
    }
    case 'avif':
    case 'heic': {
      const heif = readHeif(bytes);
      const own = normalizeOrientation(heif?.orientation);
      const main = decodedPreview(whole(MIME_TYPES[format]), heif?.width ?? null, heif?.height ?? null, own, wanted);
      const fallback = heif ? heifJpeg(heif.jpeg, heif.exif, wanted) : null;
      return fallback ? { ...main, fallback } : main;
    }
    case 'jxl': {
      const jxl = readJxl(bytes);
      const own = normalizeOrientation(jxl?.orientation);
      return decodedPreview(whole(MIME_TYPES.jxl), jxl?.width ?? null, jxl?.height ?? null, own, wanted);
    }
    case 'lopsy':
      return null;
  }
}
