/**
 * The WebP container (RIFF): its chunks, the picture's size, and a rewrite
 * in the extended form, so a browser-encoded WebP can carry an ICC profile
 * and EXIF. Only container structure is touched: the image data (`ALPH`,
 * `VP8 `, `VP8L`, the animation's chunks) is copied as it was. The bytes
 * come from a browser's encoder, but every size is checked as if they came
 * from anywhere: input that is not a well-formed WebP comes back unchanged.
 */

/** The largest side a WebP can have: its frame headers hold 14 bits. */
export const WEBP_MAX_SIDE = 16383;

/** VP8X flags. */
const FLAG_ICC = 0x20;
const FLAG_ALPHA = 0x10;
const FLAG_EXIF = 0x08;
const FLAG_XMP = 0x04;
const FLAG_ANIMATION = 0x02;

/** The largest RIFF payload a 32-bit size can say, kept even. */
const MAX_RIFF_SIZE = 0xfffffffe;

/** One chunk: its four-character type and its payload, without the padding byte. */
export interface WebpChunk {
  readonly type: string;
  readonly data: Uint8Array;
}

/** What a WebP's chunks say about its picture. */
export interface WebpInfo {
  readonly chunks: readonly WebpChunk[];
  /** The canvas's size: `VP8X`'s when there is one, else the frame header's. */
  readonly width: number;
  readonly height: number;
  readonly hasAlpha: boolean;
  /** Whether the file is already in the extended form (`VP8X` first). */
  readonly isExtended: boolean;
}

function ascii(b: Uint8Array, at: number, length: number): string {
  let s = '';
  for (let i = 0; i < length; i++) s += String.fromCharCode(b[at + i] ?? 0);
  return s;
}

function u16le(b: Uint8Array, at: number): number {
  return (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8);
}

function u24le(b: Uint8Array, at: number): number {
  return (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8) | ((b[at + 2] ?? 0) << 16);
}

function u32le(b: Uint8Array, at: number): number {
  return ((b[at] ?? 0) | ((b[at + 1] ?? 0) << 8) | ((b[at + 2] ?? 0) << 16) | ((b[at + 3] ?? 0) << 24)) >>> 0;
}

function putU24le(out: Uint8Array, at: number, value: number): void {
  out[at] = value & 0xff;
  out[at + 1] = (value >>> 8) & 0xff;
  out[at + 2] = (value >>> 16) & 0xff;
}

function putU32le(out: Uint8Array, at: number, value: number): void {
  out[at] = value & 0xff;
  out[at + 1] = (value >>> 8) & 0xff;
  out[at + 2] = (value >>> 16) & 0xff;
  out[at + 3] = (value >>> 24) & 0xff;
}

/** Whether the bytes start as a WebP file does: `RIFF`, a size, `WEBP`. */
export function isWebp(data: Uint8Array): boolean {
  return data.length >= 12 && ascii(data, 0, 4) === 'RIFF' && ascii(data, 8, 4) === 'WEBP';
}

/** The chunks inside the RIFF, or null when a size runs past its end or a chunk is cut short. */
function readChunks(data: Uint8Array): WebpChunk[] | null {
  if (!isWebp(data)) return null;
  const riffSize = u32le(data, 4);
  if (riffSize < 4 || riffSize > data.length - 8) return null;
  const end = 8 + riffSize;
  const chunks: WebpChunk[] = [];
  let p = 12;
  while (p < end) {
    if (end - p < 8) return null;
    const type = ascii(data, p, 4);
    const size = u32le(data, p + 4);
    const start = p + 8;
    // Odd-sized chunks are followed by one padding byte, which the RIFF size counts.
    const padded = size + (size & 1);
    if (padded > end - start) return null;
    chunks.push({ type, data: data.subarray(start, start + size) });
    p = start + padded;
  }
  return chunks;
}

/** The size and alpha of a lossy (`VP8 `) or lossless (`VP8L`) frame, or null when its header is not one. */
function frameSize(chunk: WebpChunk): { width: number; height: number; hasAlpha: boolean } | null {
  const d = chunk.data;
  if (chunk.type === 'VP8 ') {
    // A key frame: 3 bytes of frame tag, the start code 9d 01 2a, then 14-bit width and height with 2 bits of scale.
    if (d.length < 10 || d[3] !== 0x9d || d[4] !== 0x01 || d[5] !== 0x2a) return null;
    return { width: u16le(d, 6) & 0x3fff, height: u16le(d, 8) & 0x3fff, hasAlpha: false };
  }
  if (chunk.type === 'VP8L') {
    // The signature, then 14 bits each of width - 1 and height - 1, then the alpha hint.
    if (d.length < 5 || d[0] !== 0x2f) return null;
    const bits = u32le(d, 1);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1, hasAlpha: ((bits >>> 28) & 1) === 1 };
  }
  return null;
}

/** The file's chunks and its picture's size, or null when it is not a WebP this can read. */
export function readWebp(data: Uint8Array): WebpInfo | null {
  const chunks = readChunks(data);
  if (!chunks || chunks.length === 0) return null;
  const first = chunks[0];
  if (first?.type === 'VP8X') {
    if (first.data.length < 10) return null;
    const flags = first.data[0] ?? 0;
    const hasAlpha = (flags & FLAG_ALPHA) !== 0 || chunks.some((c) => c.type === 'ALPH');
    return { chunks, width: u24le(first.data, 4) + 1, height: u24le(first.data, 7) + 1, hasAlpha, isExtended: true };
  }
  // The simple form: one frame chunk and nothing else that matters.
  const frame = chunks.map(frameSize).find((size) => size !== null);
  if (!frame || frame.width === 0 || frame.height === 0) return null;
  return { chunks, width: frame.width, height: frame.height, hasAlpha: frame.hasAlpha, isExtended: false };
}

const IMAGE_CHUNKS: ReadonlySet<string> = new Set(['ANIM', 'ANMF', 'ALPH', 'VP8 ', 'VP8L']);

function chunkBytes(chunk: WebpChunk): number {
  return 8 + chunk.data.length + (chunk.data.length & 1);
}

function vp8x(info: WebpInfo, chunks: readonly WebpChunk[], previousFlags: number): WebpChunk {
  const has = (type: string) => chunks.some((c) => c.type === type);
  let flags = 0;
  if (has('ICCP')) flags |= FLAG_ICC;
  if (info.hasAlpha || has('ALPH')) flags |= FLAG_ALPHA;
  if (has('EXIF')) flags |= FLAG_EXIF;
  if (has('XMP ')) flags |= FLAG_XMP;
  if (has('ANIM') || (previousFlags & FLAG_ANIMATION) !== 0) flags |= FLAG_ANIMATION;
  const data = new Uint8Array(10);
  data[0] = flags;
  putU24le(data, 4, info.width - 1);
  putU24le(data, 7, info.height - 1);
  return { type: 'VP8X', data };
}

/** The chunks written out as a RIFF/WEBP file, or null when they would not fit in one. */
function writeWebp(chunks: readonly WebpChunk[]): Uint8Array | null {
  const riffSize = 4 + chunks.reduce((n, c) => n + chunkBytes(c), 0);
  if (riffSize > MAX_RIFF_SIZE) return null;
  const out = new Uint8Array(8 + riffSize);
  out.set([0x52, 0x49, 0x46, 0x46], 0);
  putU32le(out, 4, riffSize);
  out.set([0x57, 0x45, 0x42, 0x50], 8);
  let at = 12;
  for (const chunk of chunks) {
    for (let i = 0; i < 4; i++) out[at + i] = chunk.type.charCodeAt(i) & 0xff;
    putU32le(out, at + 4, chunk.data.length);
    out.set(chunk.data, at + 8);
    // The padding byte is left zero.
    at += chunkBytes(chunk);
  }
  return out;
}

/**
 * The WebP with `payload` as its only chunk of `type` (`ICCP` or `EXIF`),
 * in the extended form: `VP8X` first with its flags and canvas size, then
 * `ICCP`, the image data as it was (`ANIM`, `ANMF`, `ALPH`, `VP8 `,
 * `VP8L`, in their order), `EXIF`, `XMP `, then any other chunk in its
 * order. A null `payload` only removes that chunk. Every other chunk is
 * kept. Input that is not a well-formed WebP, and a removal from a file
 * that has no such chunk, come back unchanged.
 */
export function replaceWebpChunk(data: Uint8Array, type: 'ICCP' | 'EXIF', payload: Uint8Array | null): Uint8Array {
  const info = readWebp(data);
  if (!info) return data;
  if (payload === null && !info.chunks.some((c) => c.type === type)) return data;
  const previousFlags = info.isExtended ? (info.chunks[0]?.data[0] ?? 0) : 0;
  const kept = info.chunks.filter((c) => c.type !== 'VP8X' && c.type !== type);
  const replaced = payload === null ? kept : [...kept, { type, data: payload }];
  const of = (wanted: string) => replaced.filter((c) => c.type === wanted);
  const image = replaced.filter((c) => IMAGE_CHUNKS.has(c.type));
  if (!image.some((c) => c.type === 'VP8 ' || c.type === 'VP8L' || c.type === 'ANMF')) return data;
  const others = replaced.filter((c) => !IMAGE_CHUNKS.has(c.type) && c.type !== 'ICCP' && c.type !== 'EXIF' && c.type !== 'XMP ');
  const body = [...of('ICCP'), ...image, ...of('EXIF'), ...of('XMP '), ...others];
  return writeWebp([vp8x(info, body, previousFlags), ...body]) ?? data;
}

/**
 * The WebP tagged with an ICC profile (`ICCP`, replacing any the encoder
 * wrote): the profile of the space its pixels are in. Input that is not a
 * well-formed WebP comes back unchanged.
 */
export function withWebpIccProfile(data: Uint8Array, icc: Uint8Array): Uint8Array {
  return replaceWebpChunk(data, 'ICCP', icc);
}
