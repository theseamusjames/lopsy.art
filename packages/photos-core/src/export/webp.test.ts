import { describe, expect, it } from 'vitest';
import { insertWebpExif } from './exif-writer';
import { WEBP_MAX_SIDE, isWebp, readWebp, replaceWebpChunk, withWebpIccProfile } from './webp';

function ascii(text: string): number[] {
  return [...text].map((c) => c.charCodeAt(0));
}

function u32le(v: number): number[] {
  return [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
}

/** A chunk as it sits in the file: type, size, payload, and a zero after an odd payload. */
function chunk(type: string, payload: readonly number[]): number[] {
  return [...ascii(type), ...u32le(payload.length), ...payload, ...(payload.length & 1 ? [0] : [])];
}

function riff(...chunks: number[][]): Uint8Array {
  const body = [...ascii('WEBP'), ...chunks.flat()];
  return Uint8Array.from([...ascii('RIFF'), ...u32le(body.length), ...body]);
}

/** A lossy key frame's header for `width` × `height`, then a few bytes standing for the picture (13 in all: odd, so padded). */
function vp8(width: number, height: number): number[] {
  return [0x50, 0x01, 0x00, 0x9d, 0x01, 0x2a, width & 0xff, (width >> 8) & 0x3f, height & 0xff, (height >> 8) & 0x3f, 0xaa, 0xbb, 0xcc];
}

/** A lossless header: signature, 14 bits each of width - 1 and height - 1, the alpha hint, version 0; then picture bytes. */
function vp8l(width: number, height: number, hasAlpha: boolean): number[] {
  const bits = ((width - 1) | ((height - 1) << 14) | (hasAlpha ? 1 << 28 : 0)) >>> 0;
  return [0x2f, ...u32le(bits), 0x11, 0x22, 0x33];
}

function vp8xPayload(flags: number, width: number, height: number): number[] {
  const w = width - 1;
  const h = height - 1;
  return [flags, 0, 0, 0, w & 0xff, (w >> 8) & 0xff, (w >> 16) & 0xff, h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff];
}

const ICC = [0x00, 0x00, 0x02, 0x30, 0x6c]; // odd length: padded
const ICC_2 = [0x61, 0x63, 0x73, 0x70];
/** A big-endian TIFF header, as `buildExportExif` starts. */
const TIFF = [0x4d, 0x4d, 0x00, 0x2a, 0, 0, 0, 8, 0, 0, 0, 0, 0, 0];

const lossy = () => riff(chunk('VP8 ', vp8(300, 200)));
const lossless = (hasAlpha: boolean) => riff(chunk('VP8L', vp8l(640, 480, hasAlpha)));

function chunkTypes(file: Uint8Array): string[] {
  return readWebp(file)?.chunks.map((c) => c.type) ?? [];
}

describe('reading a WebP', () => {
  it('knows a WebP by its RIFF header', () => {
    expect(isWebp(lossy())).toBe(true);
    expect(isWebp(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]))).toBe(false);
    expect(isWebp(new Uint8Array())).toBe(false);
  });

  it('reads the size from a lossy frame, a lossless header and VP8X', () => {
    expect(readWebp(lossy())).toMatchObject({ width: 300, height: 200, hasAlpha: false, isExtended: false });
    expect(readWebp(lossless(false))).toMatchObject({ width: 640, height: 480, hasAlpha: false, isExtended: false });
    expect(readWebp(lossless(true))).toMatchObject({ width: 640, height: 480, hasAlpha: true });
    const extended = riff(chunk('VP8X', vp8xPayload(0x10, 5000, 4000)), chunk('ALPH', [1, 2, 3]), chunk('VP8 ', vp8(5000 & 0x3fff, 4000)));
    expect(readWebp(extended)).toMatchObject({ width: 5000, height: 4000, hasAlpha: true, isExtended: true });
  });

  it('reads the largest side the format has', () => {
    expect(readWebp(riff(chunk('VP8 ', vp8(WEBP_MAX_SIDE, WEBP_MAX_SIDE))))).toMatchObject({ width: 16383, height: 16383 });
    expect(readWebp(riff(chunk('VP8L', vp8l(WEBP_MAX_SIDE, 1, false))))).toMatchObject({ width: 16383, height: 1 });
  });
});

describe('rewriting a WebP in the extended form', () => {
  it('tags a simple lossy file: VP8X, ICCP, the frame as it was, the RIFF size fixed', () => {
    const out = withWebpIccProfile(lossy(), Uint8Array.from(ICC));
    expect(Array.from(out)).toEqual(Array.from(riff(chunk('VP8X', vp8xPayload(0x20, 300, 200)), chunk('ICCP', ICC), chunk('VP8 ', vp8(300, 200)))));
    // Byte by byte where it matters: the VP8X flags and 24-bit canvas, the ICC padding, the RIFF size.
    expect(Array.from(out.subarray(12, 30))).toEqual([...ascii('VP8X'), 10, 0, 0, 0, 0x20, 0, 0, 0, 0x2b, 0x01, 0x00, 0xc7, 0x00, 0x00]);
    expect(Array.from(out.subarray(30, 43))).toEqual([...ascii('ICCP'), 5, 0, 0, 0, ...ICC]);
    expect(out[43]).toBe(0);
    expect(new DataView(out.buffer, out.byteOffset).getUint32(4, true)).toBe(out.length - 8);
    expect((out.length - 8) % 2).toBe(0);
  });

  it('puts EXIF after a lossless frame, and sets the alpha flag from its header', () => {
    const out = insertWebpExif(lossless(true), Uint8Array.from(TIFF));
    expect(Array.from(out)).toEqual(Array.from(riff(chunk('VP8X', vp8xPayload(0x10 | 0x08, 640, 480)), chunk('VP8L', vp8l(640, 480, true)), chunk('EXIF', TIFF))));
    const opaque = insertWebpExif(lossless(false), Uint8Array.from(TIFF));
    expect(readWebp(opaque)?.chunks[0]?.data[0]).toBe(0x08);
  });

  it('writes the TIFF block itself as the EXIF chunk, with no Exif header in front', () => {
    const out = insertWebpExif(lossy(), Uint8Array.from(TIFF));
    const exif = readWebp(out)?.chunks.find((c) => c.type === 'EXIF');
    expect(Array.from(exif?.data ?? [])).toEqual(TIFF);
  });

  it('orders ICCP before the image and EXIF after it, whichever is added first', () => {
    const iccFirst = insertWebpExif(withWebpIccProfile(lossy(), Uint8Array.from(ICC)), Uint8Array.from(TIFF));
    const exifFirst = withWebpIccProfile(insertWebpExif(lossy(), Uint8Array.from(TIFF)), Uint8Array.from(ICC));
    expect(Array.from(iccFirst)).toEqual(Array.from(exifFirst));
    expect(chunkTypes(iccFirst)).toEqual(['VP8X', 'ICCP', 'VP8 ', 'EXIF']);
    expect(readWebp(iccFirst)?.chunks[0]?.data[0]).toBe(0x20 | 0x08);
  });

  it('keeps an extended file’s canvas, alpha, XMP and unknown chunks, in their places', () => {
    const extended = riff(
      chunk('VP8X', vp8xPayload(0x10 | 0x04, 300, 200)),
      chunk('ALPH', [9, 8, 7]),
      chunk('VP8 ', vp8(300, 200)),
      chunk('XMP ', ascii('<x/>')),
      chunk('ZZZZ', [1]),
    );
    const out = withWebpIccProfile(extended, Uint8Array.from(ICC));
    expect(Array.from(out)).toEqual(
      Array.from(
        riff(
          chunk('VP8X', vp8xPayload(0x20 | 0x10 | 0x04, 300, 200)),
          chunk('ICCP', ICC),
          chunk('ALPH', [9, 8, 7]),
          chunk('VP8 ', vp8(300, 200)),
          chunk('XMP ', ascii('<x/>')),
          chunk('ZZZZ', [1]),
        ),
      ),
    );
  });

  it('keeps an animation’s chunks and flag', () => {
    const frame = [0, 0, 0, 0, 0, 0, 0x2b, 0x01, 0x00, 0xc7, 0x00, 0x00, 100, 0, 0, 0, ...chunk('VP8 ', vp8(300, 200))];
    const animated = riff(chunk('VP8X', vp8xPayload(0x02, 300, 200)), chunk('ANIM', [0, 0, 0, 0, 0, 0]), chunk('ANMF', frame));
    const out = withWebpIccProfile(animated, Uint8Array.from(ICC));
    expect(chunkTypes(out)).toEqual(['VP8X', 'ICCP', 'ANIM', 'ANMF']);
    expect(readWebp(out)?.chunks[0]?.data[0]).toBe(0x20 | 0x02);
  });

  it('replaces a chunk of the same kind, and does the same again to its own output', () => {
    const once = withWebpIccProfile(lossy(), Uint8Array.from(ICC));
    expect(Array.from(withWebpIccProfile(once, Uint8Array.from(ICC)))).toEqual(Array.from(once));
    const other = withWebpIccProfile(once, Uint8Array.from(ICC_2));
    const iccs = readWebp(other)?.chunks.filter((c) => c.type === 'ICCP') ?? [];
    expect(iccs.map((c) => Array.from(c.data))).toEqual([ICC_2]);
    const exif = insertWebpExif(once, Uint8Array.from(TIFF));
    expect(Array.from(insertWebpExif(exif, Uint8Array.from(TIFF)))).toEqual(Array.from(exif));
  });

  it('removes EXIF with a null block, and leaves a file without it as it is', () => {
    const tagged = insertWebpExif(withWebpIccProfile(lossy(), Uint8Array.from(ICC)), Uint8Array.from(TIFF));
    const removed = insertWebpExif(tagged, null);
    expect(chunkTypes(removed)).toEqual(['VP8X', 'ICCP', 'VP8 ']);
    expect(readWebp(removed)?.chunks[0]?.data[0]).toBe(0x20);
    const plain = lossy();
    expect(insertWebpExif(plain, null)).toBe(plain);
    expect(replaceWebpChunk(plain, 'ICCP', null)).toBe(plain);
  });
});

describe('input that is not a well-formed WebP comes back unchanged', () => {
  const icc = Uint8Array.from(ICC);
  const cases: Record<string, () => Uint8Array> = {
    'not a WebP': () => Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0]),
    empty: () => new Uint8Array(),
    'just the header': () => riff(),
    truncated: () => lossy().subarray(0, lossy().length - 3),
    'a chunk size past the end': () => {
      const file = lossy();
      file.set(u32le(400), 16);
      return file;
    },
    'a chunk size of 0xFFFFFFFF': () => {
      const file = lossy();
      file.set(u32le(0xffffffff), 16);
      return file;
    },
    'a RIFF size of 0xFFFFFFFF': () => {
      const file = lossy();
      file.set(u32le(0xffffffff), 4);
      return file;
    },
    'a RIFF size that ends inside a chunk': () => {
      const file = lossy();
      file.set(u32le(10), 4);
      return file;
    },
    'a lossy frame without its start code': () => riff(chunk('VP8 ', [0, 0, 0, 0, 0, 0, 1, 0, 1, 0])),
    'no image at all': () => riff(chunk('VP8X', vp8xPayload(0, 10, 10))),
    'a VP8X too short': () => riff(chunk('VP8X', [0, 0, 0]), chunk('VP8 ', vp8(10, 10))),
    'a chunk header cut short': () => {
      const whole = riff(chunk('VP8 ', vp8(300, 200)), [0x41, 0x42]);
      return whole;
    },
  };
  for (const [name, make] of Object.entries(cases)) {
    it(name, () => {
      const file = make();
      expect(() => withWebpIccProfile(file, icc)).not.toThrow();
      expect(withWebpIccProfile(file, icc)).toBe(file);
      expect(insertWebpExif(file, Uint8Array.from(TIFF))).toBe(file);
    });
  }
});
