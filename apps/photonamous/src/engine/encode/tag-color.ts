/**
 * A browser-encoded file tagged with the colour space its pixels are in
 * (`develop-engine.ts` `tagColor` gives the profile). Only the file's
 * head is read and rewritten: a PNG's chunks before its image data, a
 * JPEG's segments before its scan. The rest stays the encoder's Blob,
 * sliced, so a large file is never copied into the page whole (review
 * 6.16). A WebP's RIFF sizes change with its profile, so it is rewritten
 * whole, as is a file whose head is not where it is expected.
 */

import { withJpegIccProfile, withPngColorTag, type EmbeddedIccProfile } from '@lopsy/image-metadata';
import { withoutJpegIccProfile, withoutPngColorChunks } from '@lopsy/photos-core/export/color-tag';
import { withWebpIccProfile } from '@lopsy/photos-core/export/webp';

const PNG_MIME = 'image/png';
const JPEG_MIME = 'image/jpeg';
const WEBP_MIME = 'image/webp';

/** How much of a file is read for its head: a browser writes its chunks or segments before the image data well inside it. */
export const TAG_HEAD_BYTES = 1 << 16;

/** A PNG's `IEND` chunk: what the chunk walkers stop at. */
const PNG_IEND = Uint8Array.of(0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82);

/** Where a PNG's first `IDAT` chunk starts in `head`; null when it is not there. */
function pngDataStart(head: Uint8Array): number | null {
  let at = 8;
  while (at + 8 <= head.length) {
    const length = (((head[at] ?? 0) << 24) >>> 0) + ((head[at + 1] ?? 0) << 16) + ((head[at + 2] ?? 0) << 8) + (head[at + 3] ?? 0);
    const type = String.fromCharCode(head[at + 4] ?? 0, head[at + 5] ?? 0, head[at + 6] ?? 0, head[at + 7] ?? 0);
    if (type === 'IDAT') return at;
    if (type === 'IEND') return null;
    at += 12 + length;
  }
  return null;
}

/** Where a JPEG's scan (SOS) segment starts in `head`; null when it is not there. */
function jpegScanStart(head: Uint8Array): number | null {
  if (head[0] !== 0xff || head[1] !== 0xd8) return null;
  let at = 2;
  while (at + 4 <= head.length) {
    if (head[at] !== 0xff) return null;
    const marker = head[at + 1] ?? 0;
    if (marker === 0xda) return at;
    if (marker === 0xd9) return null;
    at += 2 + (((head[at + 2] ?? 0) << 8) | (head[at + 3] ?? 0));
  }
  return null;
}

/**
 * `data` (a whole PNG or JPEG, or a head ending as one would) tagged with
 * `icc` (a PNG with `pngIcc`, the sRGB chunk when there is none), the
 * encoder's own tag taken out first when `replace`.
 */
function tagged(data: Uint8Array, type: string, icc: EmbeddedIccProfile, pngIcc: EmbeddedIccProfile | undefined, replace: boolean): Uint8Array {
  if (type === PNG_MIME) return withPngColorTag(replace ? withoutPngColorChunks(data) : data, pngIcc);
  return withJpegIccProfile(replace ? withoutJpegIccProfile(data) : data, icc);
}

/**
 * `blob` (a PNG, JPEG or WebP the browser encoded) with `icc`'s profile.
 * A PNG or JPEG the encoder tagged itself keeps its tag, unless `replace`
 * (a file drawn on a canvas of another space, whose tag would lie); a PNG
 * given no `icc` gets the sRGB chunk alone. A WebP always gets the profile,
 * in place of any the encoder wrote. Any other blob is as it was.
 */
export async function tagFileColor(blob: Blob, icc: EmbeddedIccProfile, options: { replace: boolean; pngSrgbChunk: boolean }): Promise<Blob> {
  const type = blob.type;
  if (type === WEBP_MIME) {
    const data = new Uint8Array(await blob.arrayBuffer());
    const webp = withWebpIccProfile(data, icc.data);
    return webp === data ? blob : new Blob([webp as BlobPart], { type });
  }
  if (type !== PNG_MIME && type !== JPEG_MIME) return blob;
  const pngIcc = options.pngSrgbChunk ? undefined : icc;
  const head = new Uint8Array(await blob.slice(0, TAG_HEAD_BYTES).arrayBuffer());
  const split = type === PNG_MIME ? pngDataStart(head) : jpegScanStart(head);
  if (split === null || head.length === blob.size) {
    // The whole file: its head was not found where a browser puts it, or the file is that small anyway.
    const data = head.length === blob.size ? head : new Uint8Array(await blob.arrayBuffer());
    const out = tagged(data, type, icc, pngIcc, options.replace);
    return out === data ? blob : new Blob([out as BlobPart], { type });
  }
  // The head alone, ending as the walkers need: a PNG's chunks closed by IEND, a JPEG's up to its scan's marker.
  const end = type === PNG_MIME ? split : split + 4;
  const part = type === PNG_MIME ? new Uint8Array(split + PNG_IEND.length) : head.subarray(0, end);
  if (type === PNG_MIME) {
    part.set(head.subarray(0, split));
    part.set(PNG_IEND, split);
  }
  const out = tagged(part, type, icc, pngIcc, options.replace);
  if (out === part) return blob;
  const newHead = type === PNG_MIME ? out.subarray(0, out.length - PNG_IEND.length) : out;
  return new Blob([newHead as BlobPart, blob.slice(end)], { type });
}
