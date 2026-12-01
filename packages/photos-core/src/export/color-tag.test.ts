import { describe, expect, it } from 'vitest';
import { withoutJpegIccProfile, withoutPngColorChunks } from './color-tag';

function segment(marker: number, body: number[]): number[] {
  const length = body.length + 2;
  return [0xff, marker, length >> 8, length & 0xff, ...body];
}

const ascii = (text: string) => Array.from(text, (c) => c.charCodeAt(0));

/** SOI, JFIF, an ICC profile in two parts, a comment, the scan's header, entropy-coded bytes and EOI. */
function jpeg(withProfile: boolean): Uint8Array {
  const icc = (part: number) => segment(0xe2, [...ascii('ICC_PROFILE\0'), part, 2, 1, 2, 3]);
  return Uint8Array.from([
    0xff,
    0xd8,
    ...segment(0xe0, ascii('JFIF\0')),
    ...(withProfile ? [...icc(1), ...icc(2)] : []),
    ...segment(0xfe, ascii('hi')),
    // An APP2 that is not a profile stays.
    ...segment(0xe2, ascii('MPF\0')),
    ...segment(0xda, [1, 2, 3]),
    // Scan data that happens to look like a profile segment is never read.
    0xff,
    0x00,
    ...ascii('ICC_PROFILE\0'),
    0xff,
    0xd9,
  ]);
}

function chunk(type: string, data: number[]): number[] {
  const n = data.length;
  // The CRC is not checked here: chunks are moved whole.
  return [n >>> 24, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff, ...ascii(type), ...data, 0, 0, 0, 0];
}

function png(types: string[]): Uint8Array {
  return Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...types.flatMap((t) => chunk(t, t === 'IEND' ? [] : [1, 2, 3]))]);
}

function pngTypes(data: Uint8Array): string[] {
  const out: string[] = [];
  let at = 8;
  while (at + 12 <= data.length) {
    const length = ((data[at] ?? 0) << 24) | ((data[at + 1] ?? 0) << 16) | ((data[at + 2] ?? 0) << 8) | (data[at + 3] ?? 0);
    out.push(String.fromCharCode(...data.subarray(at + 4, at + 8)));
    at += 12 + length;
  }
  return out;
}

describe('taking a browser’s colour tag out', () => {
  it('removes every part of a JPEG’s ICC profile and nothing else', () => {
    const tagged = jpeg(true);
    const plain = jpeg(false);
    expect(Array.from(withoutJpegIccProfile(tagged))).toEqual(Array.from(plain));
    // None to remove: the same bytes, not a copy.
    expect(withoutJpegIccProfile(plain)).toBe(plain);
  });

  it('leaves a JPEG it cannot walk as it is', () => {
    const tagged = jpeg(true);
    const cut = tagged.subarray(0, 30);
    expect(withoutJpegIccProfile(cut)).toBe(cut);
    const notJpeg = Uint8Array.from([1, 2, 3, 4, 5]);
    expect(withoutJpegIccProfile(notJpeg)).toBe(notJpeg);
    // A segment whose length runs past the end.
    const long = Uint8Array.from([0xff, 0xd8, 0xff, 0xe2, 0x40, 0x00, 1, 2]);
    expect(withoutJpegIccProfile(long)).toBe(long);
  });

  it('removes a PNG’s colour chunks and keeps the rest in order', () => {
    const tagged = png(['IHDR', 'sRGB', 'gAMA', 'cHRM', 'iCCP', 'cICP', 'eXIf', 'IDAT', 'IEND']);
    expect(pngTypes(withoutPngColorChunks(tagged))).toEqual(['IHDR', 'eXIf', 'IDAT', 'IEND']);
    const plain = png(['IHDR', 'IDAT', 'IEND']);
    expect(withoutPngColorChunks(plain)).toBe(plain);
  });

  it('leaves a PNG it cannot walk as it is', () => {
    const tagged = png(['IHDR', 'sRGB', 'IDAT', 'IEND']);
    const cut = tagged.subarray(0, tagged.length - 6);
    expect(withoutPngColorChunks(cut)).toBe(cut);
    const notPng = Uint8Array.from([0x89, 0x50, 0x4e, 0x47]);
    expect(withoutPngColorChunks(notPng)).toBe(notPng);
  });
});
