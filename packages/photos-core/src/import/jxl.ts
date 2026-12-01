/**
 * JPEG XL (ISO/IEC 18181), read for import: a bare codestream (starting
 * 0xff 0x0a) or the box container (starting with the `JXL ` signature
 * box). From the codestream's headers, its size and orientation; from the
 * container, the `Exif` box. Nothing is decoded. An `Exif` box compressed
 * with Brotli (`brob`) is not read: there is no Brotli here. Every read is
 * bounds-checked; malformed input gives nulls, never an exception.
 */

import { exifPayload } from './heif';

const SIGNATURE_BOX = [0, 0, 0, 0x0c, 0x4a, 0x58, 0x4c, 0x20, 0x0d, 0x0a, 0x87, 0x0a];

export function isJxlCodestream(bytes: Uint8Array): boolean {
  return bytes[0] === 0xff && bytes[1] === 0x0a;
}

export function isJxlContainer(bytes: Uint8Array): boolean {
  return SIGNATURE_BOX.every((v, i) => bytes[i] === v);
}

export function isJxl(bytes: Uint8Array): boolean {
  return isJxlCodestream(bytes) || isJxlContainer(bytes);
}

export interface JxlInfo {
  /** The picture's size as coded, before orientation; null when the header could not be read. */
  readonly width: number | null;
  readonly height: number | null;
  /** The codestream's orientation (an EXIF orientation, 1 to 8), which a decoder applies. */
  readonly orientation: number;
  /** The `Exif` box's TIFF block; null when there is none (always for a bare codestream). */
  readonly exif: Uint8Array | null;
}

/** Reads bits least significant first, as JPEG XL's headers are written; past the end reads zeros and marks the read bad. */
class Bits {
  private at = 0;
  overrun = false;
  constructor(
    private readonly bytes: Uint8Array,
    private readonly start: number,
    private readonly end: number,
  ) {}

  read(count: number): number {
    let value = 0;
    for (let i = 0; i < count; i++) {
      const byte = this.start + (this.at >> 3);
      if (byte >= this.end) {
        this.overrun = true;
        return 0;
      }
      const bit = ((this.bytes[byte] ?? 0) >> (this.at & 7)) & 1;
      value += bit * 2 ** i;
      this.at++;
    }
    return value;
  }

  bool(): boolean {
    return this.read(1) === 1;
  }

  /** U32(Bits(9), Bits(13), Bits(18), Bits(30)), the distribution of a size. */
  size(): number {
    const widths = [9, 13, 18, 30];
    return this.read(widths[this.read(2)] ?? 9);
  }
}

/** Aspect ratios a SizeHeader names instead of a width: width = height × num / den. */
const RATIOS: readonly (readonly [number, number])[] = [
  [1, 1],
  [12, 10],
  [4, 3],
  [3, 2],
  [16, 9],
  [5, 4],
  [2, 1],
];

/** The SizeHeader and the orientation of the ImageMetadata after it, in a codestream in `[start, end)`. */
function readCodestreamHeader(bytes: Uint8Array, start: number, end: number): { width: number; height: number; orientation: number } | null {
  if (bytes[start] !== 0xff || bytes[start + 1] !== 0x0a) return null;
  const bits = new Bits(bytes, start + 2, end);
  const div8 = bits.bool();
  const height = div8 ? 8 * (1 + bits.read(5)) : 1 + bits.size();
  const ratio = bits.read(3);
  let width: number;
  if (ratio === 0) {
    width = div8 ? 8 * (1 + bits.read(5)) : 1 + bits.size();
  } else {
    const [num, den] = RATIOS[ratio - 1] ?? [1, 1];
    width = Math.floor((height * num) / den);
  }
  let orientation = 1;
  const allDefault = bits.bool();
  if (!allDefault && bits.bool()) orientation = 1 + bits.read(3);
  if (bits.overrun) return null;
  return { width, height, orientation };
}

interface Box {
  readonly type: string;
  readonly start: number;
  readonly end: number;
}

function u32(b: Uint8Array, at: number): number {
  return (((b[at] ?? 0) << 24) | ((b[at + 1] ?? 0) << 16) | ((b[at + 2] ?? 0) << 8) | (b[at + 3] ?? 0)) >>> 0;
}

function containerBoxes(b: Uint8Array): Box[] {
  const out: Box[] = [];
  let p = 0;
  while (p + 8 <= b.length) {
    let size = u32(b, p);
    const type = String.fromCharCode(b[p + 4] ?? 0, b[p + 5] ?? 0, b[p + 6] ?? 0, b[p + 7] ?? 0);
    let header = 8;
    if (size === 1) {
      const value = u32(b, p + 8) * 2 ** 32 + u32(b, p + 12);
      if (!Number.isSafeInteger(value)) break;
      size = value;
      header = 16;
    } else if (size === 0) {
      size = b.length - p;
    }
    if (size < header || p + size > b.length) {
      // The codestream box may be cut short (a file still reading); its start is enough for the header.
      if (type === 'jxlc' || type === 'jxlp') out.push({ type, start: p + header, end: b.length });
      break;
    }
    out.push({ type, start: p + header, end: p + size });
    p += size;
  }
  return out;
}

/** What import reads from a JPEG XL file; null when `bytes` is not one. */
export function readJxl(bytes: Uint8Array): JxlInfo | null {
  if (isJxlCodestream(bytes)) {
    const header = readCodestreamHeader(bytes, 0, bytes.length);
    return { width: header?.width ?? null, height: header?.height ?? null, orientation: header?.orientation ?? 1, exif: null };
  }
  if (!isJxlContainer(bytes)) return null;
  let header: ReturnType<typeof readCodestreamHeader> = null;
  let exif: Uint8Array | null = null;
  for (const box of containerBoxes(bytes)) {
    if (box.type === 'jxlc' && !header) header = readCodestreamHeader(bytes, box.start, box.end);
    // Partial codestreams: the first (index 0) holds the headers, after its 4-byte index.
    else if (box.type === 'jxlp' && !header && (u32(bytes, box.start) & 0x7fffffff) === 0) header = readCodestreamHeader(bytes, box.start + 4, box.end);
    else if (box.type === 'Exif' && !exif) exif = exifPayload(bytes.subarray(box.start, box.end));
  }
  return { width: header?.width ?? null, height: header?.height ?? null, orientation: header?.orientation ?? 1, exif };
}
