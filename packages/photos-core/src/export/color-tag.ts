/**
 * Taking a browser's own colour tag out of a file it encoded, so that the
 * profile of the space the pixels are really in can go in its place. A file
 * in a space no canvas can be tagged with (Adobe RGB (1998) compatible) is
 * drawn on an sRGB canvas, whose numbers are the file's, and Chromium tags
 * every JPEG it encodes with sRGB: left in, that tag would say the wrong
 * space, and a reader takes the first profile it finds.
 *
 * Only container structure is touched: the JPEG's segments before its scan
 * and the PNG's chunks, never the image data. Every length is checked as if
 * the bytes came from anywhere: input that is not a well-formed file of its
 * kind comes back unchanged.
 */

const ICC_IDENTIFIER = 'ICC_PROFILE\0';

function startsWith(data: Uint8Array, at: number, text: string): boolean {
  if (at + text.length > data.length) return false;
  for (let i = 0; i < text.length; i++) if (data[at + i] !== text.charCodeAt(i)) return false;
  return true;
}

/** Copies `data` without the byte ranges in `cuts` (sorted, not overlapping). */
function without(data: Uint8Array, cuts: readonly (readonly [number, number])[]): Uint8Array {
  if (cuts.length === 0) return data;
  const removed = cuts.reduce((sum, [from, to]) => sum + (to - from), 0);
  const out = new Uint8Array(data.length - removed);
  let read = 0;
  let write = 0;
  for (const [from, to] of cuts) {
    out.set(data.subarray(read, from), write);
    write += from - read;
    read = to;
  }
  out.set(data.subarray(read), write);
  return out;
}

/**
 * A JPEG without its ICC profile: every APP2 `ICC_PROFILE` segment before
 * the scan removed. The same bytes when it has none, or when its segments
 * cannot be walked to the scan.
 */
export function withoutJpegIccProfile(data: Uint8Array): Uint8Array {
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) return data;
  const cuts: [number, number][] = [];
  let at = 2;
  for (;;) {
    if (at + 4 > data.length || data[at] !== 0xff) return data;
    const marker = data[at + 1] ?? 0;
    // The scan, or the end: every segment that can hold a profile is behind us.
    if (marker === 0xda || marker === 0xd9) break;
    const end = at + 2 + (((data[at + 2] ?? 0) << 8) | (data[at + 3] ?? 0));
    if (end > data.length || end < at + 4) return data;
    if (marker === 0xe2 && startsWith(data, at + 4, ICC_IDENTIFIER)) cuts.push([at, end]);
    at = end;
  }
  return without(data, cuts);
}

/** The PNG chunks that say what colour space a PNG's numbers are in. */
const PNG_COLOR_CHUNKS = new Set(['iCCP', 'sRGB', 'cICP', 'gAMA', 'cHRM']);

/**
 * A PNG without the chunks that say its colour space (`iCCP`, `sRGB`,
 * `cICP`, `gAMA`, `cHRM`). The same bytes when it has none, or when its
 * chunks cannot be walked to `IEND`.
 */
export function withoutPngColorChunks(data: Uint8Array): Uint8Array {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (data.length < 8 || signature.some((b, i) => data[i] !== b)) return data;
  const cuts: [number, number][] = [];
  let at = 8;
  for (;;) {
    if (at + 12 > data.length) return data;
    const length = (((data[at] ?? 0) << 24) >>> 0) + ((data[at + 1] ?? 0) << 16) + ((data[at + 2] ?? 0) << 8) + (data[at + 3] ?? 0);
    const end = at + 12 + length;
    if (end > data.length) return data;
    const type = String.fromCharCode(data[at + 4] ?? 0, data[at + 5] ?? 0, data[at + 6] ?? 0, data[at + 7] ?? 0);
    if (PNG_COLOR_CHUNKS.has(type)) cuts.push([at, end]);
    if (type === 'IEND') break;
    at = end;
  }
  return without(data, cuts);
}
