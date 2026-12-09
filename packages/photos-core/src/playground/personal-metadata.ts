/**
 * Personal metadata in a photo the playground will publish: where it was
 * taken, the camera's and lens's serial numbers, the owner's name, the
 * author and copyright lines, comments, and the blocks other programs add
 * (XMP, IPTC). `findPersonalMetadata` says what a file holds;
 * `stripJpegPersonalMetadata` makes a JPEG without it, keeping what the
 * picture needs (its orientation, its colour profile, its exposure).
 *
 * Used by `apps/photonamous/scripts/playground-set.mjs` before anything is
 * uploaded. A RAW file is never rewritten (its maker's structures are not
 * ours to edit safely): the tool lists it for the person to decide.
 * Bounds-checked throughout; a malformed file gives fewer findings, never
 * an exception.
 */

import { readRafHeader, scanJpeg, scanPng, scanWebp, isPng, isWebp } from '../import/containers';
import { openTiff, readIfdChain, readPointedIfds, TiffTag, type TiffEntry, type TiffFile, type TiffIfd } from '../import/tiff';

export interface PersonalFinding {
  /** What it is, for the report: "GPS position", "Camera serial number". */
  readonly what: string;
  /** Its value as text, when it is text; shortened. */
  readonly value: string | null;
}

/** TIFF tags that can say who took a photo, with what, or where. */
const PERSONAL_TAGS: ReadonlyMap<number, string> = new Map([
  [0x010e, 'Image description'],
  [0x013b, 'Artist'],
  [0x013c, 'Host computer'],
  [0x8298, 'Copyright'],
  [0x9286, 'User comment'],
  [0x927c, 'Maker note (may hold the camera’s serial number)'],
  [0xa420, 'Image unique ID'],
  [0xa430, 'Camera owner name'],
  [0xa431, 'Camera serial number'],
  [0xa435, 'Lens serial number'],
  [0xc62f, 'Camera serial number (DNG)'],
  [0x9c9b, 'Windows title'],
  [0x9c9c, 'Windows comment'],
  [0x9c9d, 'Windows author'],
  [0x9c9e, 'Windows keywords'],
  [0x9c9f, 'Windows subject'],
]);

const TYPE_SIZES: readonly number[] = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4];

function entryBytes(entry: TiffEntry): number {
  return (TYPE_SIZES[entry.type] ?? 0) * entry.count;
}

function entryText(tiff: TiffFile, entry: TiffEntry): string | null {
  // ASCII, BYTE and UNDEFINED; a maker note is binary, so not shown.
  if (entry.tag === 0x927c || ![1, 2, 7].includes(entry.type)) return null;
  const bytes = tiff.bytes.subarray(entry.valueOffset, entry.valueOffset + Math.min(entry.count, 200));
  let text = '';
  for (const b of bytes) if (b >= 0x20 && b < 0x7f) text += String.fromCharCode(b);
  text = text.replace(/^(ASCII|UNICODE)\s*/, '').trim();
  return text === '' ? null : text.length > 60 ? `${text.slice(0, 59)}…` : text;
}

/** Every TIFF block a file holds metadata in: the file itself (DNG, NEF, CR2, ARW, TIFF), a JPEG's, a PNG's or WebP's EXIF, a RAF's preview's. */
function tiffBlocks(bytes: Uint8Array): TiffFile[] {
  const bases: number[] = [];
  if (openTiff(bytes, 0)) bases.push(0);
  else if (bytes[0] === 0xff && bytes[1] === 0xd8) bases.push(scanJpeg(bytes).exifBase ?? -1);
  else if (isPng(bytes)) bases.push(scanPng(bytes).exifBase ?? -1);
  else if (isWebp(bytes)) bases.push(scanWebp(bytes).exifBase ?? -1);
  const raf = readRafHeader(bytes);
  if (raf) bases.push(scanJpeg(bytes, raf.jpegOffset, raf.jpegOffset + raf.jpegLength).exifBase ?? -1);
  return bases.flatMap((base) => {
    const tiff = base >= 0 ? openTiff(bytes, base) : null;
    return tiff ? [tiff] : [];
  });
}

interface TiffLocations {
  /** Personal entries, with where their value is. */
  readonly entries: { readonly entry: TiffEntry; readonly what: string; readonly tiff: TiffFile }[];
  /** GPS IFDs that hold a position. */
  readonly gps: { readonly ifd: TiffIfd; readonly tiff: TiffFile }[];
}

function locate(tiff: TiffFile): TiffLocations {
  const entries: TiffLocations['entries'] = [];
  const gps: TiffLocations['gps'] = [];
  const seen = new Set<number>();
  const visit = (ifd: TiffIfd, depth: number) => {
    if (seen.has(ifd.offset) || depth > 3) return;
    seen.add(ifd.offset);
    for (const entry of ifd.entries.values()) {
      const what = PERSONAL_TAGS.get(entry.tag);
      if (what && entryBytes(entry) > 0) entries.push({ entry, what, tiff });
    }
    for (const sub of readPointedIfds(tiff, ifd, TiffTag.GpsIfd)) {
      // A GPS IFD with a latitude or longitude is a position; one with only a version is not.
      if (sub.entries.has(0x0002) || sub.entries.has(0x0004)) gps.push({ ifd: sub, tiff });
    }
    for (const sub of readPointedIfds(tiff, ifd, TiffTag.ExifIfd)) visit(sub, depth + 1);
    for (const sub of readPointedIfds(tiff, ifd, TiffTag.SubIFDs)) visit(sub, depth + 1);
  };
  for (const ifd of readIfdChain(tiff)) visit(ifd, 0);
  return { entries, gps };
}

function indexOf(bytes: Uint8Array, text: string, from = 0, to = bytes.length): number {
  const first = text.charCodeAt(0);
  outer: for (let i = from; i <= to - text.length; i++) {
    if (bytes[i] !== first) continue;
    for (let j = 1; j < text.length; j++) if (bytes[i + j] !== text.charCodeAt(j)) continue outer;
    return i;
  }
  return -1;
}

/** What an XMP packet in the file says about people or places. */
const XMP_SIGNS: readonly (readonly [string, string])[] = [
  ['dc:creator', 'XMP creator'],
  ['dc:rights', 'XMP rights'],
  ['xmpRights:', 'XMP rights'],
  ['photoshop:Credit', 'XMP credit'],
  ['photoshop:City', 'XMP location'],
  ['Iptc4xmpCore:', 'XMP IPTC contact or location'],
  ['exif:GPSLatitude', 'XMP GPS position'],
  ['aux:SerialNumber', 'XMP camera serial number'],
  ['aux:LensSerialNumber', 'XMP lens serial number'],
  ['exifEX:BodySerialNumber', 'XMP camera serial number'],
];

function xmpFindings(bytes: Uint8Array): PersonalFinding[] {
  const out: PersonalFinding[] = [];
  let at = indexOf(bytes, '<x:xmpmeta');
  while (at >= 0) {
    const end = indexOf(bytes, '</x:xmpmeta>', at);
    const stop = end < 0 ? Math.min(bytes.length, at + 65536) : end;
    const found = XMP_SIGNS.filter(([sign]) => indexOf(bytes, sign, at, stop) >= 0).map(([, what]) => what);
    for (const what of new Set(found)) out.push({ what, value: null });
    if (found.length === 0) out.push({ what: 'XMP packet', value: null });
    at = end < 0 ? -1 : indexOf(bytes, '<x:xmpmeta', end);
  }
  return out;
}

function jpegHasIptc(bytes: Uint8Array): boolean {
  return segments(bytes).some((s) => s.marker === 0xed);
}

function gpsValue(tiff: TiffFile, ifd: TiffIfd): string | null {
  const rational = (tag: number): number[] | null => {
    const entry = ifd.entries.get(tag);
    if (!entry || entry.type !== 5 || entry.count < 3) return null;
    const values: number[] = [];
    for (let i = 0; i < 3; i++) {
      const num = tiff.view.getUint32(entry.valueOffset + i * 8, tiff.littleEndian);
      const den = tiff.view.getUint32(entry.valueOffset + i * 8 + 4, tiff.littleEndian);
      values.push(den === 0 ? 0 : num / den);
    }
    return values;
  };
  const lat = rational(0x0002);
  const lon = rational(0x0004);
  if (!lat || !lon) return null;
  const deg = (v: number[]) => ((v[0] ?? 0) + (v[1] ?? 0) / 60 + (v[2] ?? 0) / 3600).toFixed(4);
  return `${deg(lat)}, ${deg(lon)}`;
}

/** Everything personal a file holds, in the order found; nothing when it is clean. */
export function findPersonalMetadata(bytes: Uint8Array): PersonalFinding[] {
  const out: PersonalFinding[] = [];
  for (const tiff of tiffBlocks(bytes)) {
    const { entries, gps } = locate(tiff);
    for (const { ifd } of gps) out.push({ what: 'GPS position', value: gpsValue(tiff, ifd) });
    for (const { entry, what } of entries) {
      // An all-zero value (what stripping leaves) says nothing.
      const value = tiff.bytes.subarray(entry.valueOffset, entry.valueOffset + entryBytes(entry));
      if (value.every((b) => b === 0 || b === 0x20)) continue;
      out.push({ what, value: entryText(tiff, entry) });
    }
  }
  out.push(...xmpFindings(bytes));
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && jpegHasIptc(bytes)) out.push({ what: 'IPTC block (may hold names, contacts and places)', value: null });
  if (isPng(bytes) && (indexOf(bytes, 'tEXt') >= 0 || indexOf(bytes, 'iTXt') >= 0 || indexOf(bytes, 'zTXt') >= 0)) {
    out.push({ what: 'PNG text (may hold an author or comment)', value: null });
  }
  // A RAW often repeats a tag in its preview's EXIF: each finding once.
  const seen = new Set<string>();
  return out.filter((f) => {
    const key = `${f.what}\u0000${f.value ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

interface Segment {
  readonly marker: number;
  /** Offset of the 0xFF that starts it. */
  readonly start: number;
  /** Offset after it. */
  readonly end: number;
  /** Offset of its data, after the length. */
  readonly data: number;
}

/** A JPEG's marker segments before its first scan; empty when it is not a JPEG or is malformed. */
function segments(bytes: Uint8Array): Segment[] {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return [];
  const out: Segment[] = [];
  let p = 2;
  while (p + 4 <= bytes.length) {
    if (bytes[p] !== 0xff) return [];
    let q = p;
    while (bytes[q + 1] === 0xff && q + 2 < bytes.length) q++;
    const marker = bytes[q + 1] ?? 0;
    if (marker === 0xda) break;
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      p = q + 2;
      continue;
    }
    const length = ((bytes[q + 2] ?? 0) << 8) | (bytes[q + 3] ?? 0);
    if (length < 2 || q + 2 + length > bytes.length) return [];
    out.push({ marker, start: p, end: q + 2 + length, data: q + 4 });
    p = q + 2 + length;
  }
  return out;
}

function startsWith(bytes: Uint8Array, at: number, text: string): boolean {
  for (let i = 0; i < text.length; i++) if (bytes[at + i] !== text.charCodeAt(i)) return false;
  return true;
}

/**
 * A copy of the JPEG without its personal metadata: those EXIF values
 * zeroed where they lie (so every offset in the block stays right), the
 * GPS directory emptied, and the XMP, IPTC and comment segments left out.
 * The orientation, colour profile, camera, lens, exposure and time stay.
 * Null when `bytes` is not a JPEG this can rewrite.
 */
export function stripJpegPersonalMetadata(bytes: Uint8Array): Uint8Array | null {
  if (segments(bytes).length === 0) return null;
  const copy = bytes.slice();
  for (const tiff of tiffBlocks(copy)) {
    const { entries, gps } = locate(tiff);
    for (const { entry } of entries) copy.fill(0, entry.valueOffset, entry.valueOffset + entryBytes(entry));
    for (const { ifd } of gps) {
      for (const entry of ifd.entries.values()) copy.fill(0, entry.valueOffset, entry.valueOffset + entryBytes(entry));
      const count = tiff.view.getUint16(ifd.offset, tiff.littleEndian);
      copy.fill(0, ifd.offset + 2, Math.min(copy.length, ifd.offset + 2 + count * 12));
      tiff.view.setUint16(ifd.offset, 0, tiff.littleEndian);
    }
  }
  const dropped = segments(copy).filter(
    (s) => s.marker === 0xed || s.marker === 0xfe || (s.marker === 0xe1 && !startsWith(copy, s.data, 'Exif\0')),
  );
  if (dropped.length === 0) return copy;
  const parts: Uint8Array[] = [];
  let from = 0;
  for (const s of dropped) {
    parts.push(copy.subarray(from, s.start));
    from = s.end;
  }
  parts.push(copy.subarray(from));
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
