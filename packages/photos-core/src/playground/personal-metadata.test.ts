import { describe, expect, it } from 'vitest';
import { readExifAt } from '../import/exif';
import { scanJpeg } from '../import/containers';
import { findPersonalMetadata, stripJpegPersonalMetadata } from './personal-metadata';

/** Big-endian writer for a small TIFF block. */
class Writer {
  readonly bytes: number[] = [];
  u16(v: number) {
    this.bytes.push((v >> 8) & 0xff, v & 0xff);
  }
  u32(v: number) {
    this.bytes.push((v >>> 24) & 0xff, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff);
  }
  text(s: string, size: number) {
    for (let i = 0; i < size; i++) this.bytes.push(i < s.length ? s.charCodeAt(i) : 0);
  }
  entry(tag: number, type: number, count: number, value: number) {
    this.u16(tag);
    this.u16(type);
    this.u32(count);
    this.u32(value);
  }
}

/** EXIF with orientation 6, an artist, a camera serial number and a GPS position. */
function exifBlock(): number[] {
  const w = new Writer();
  w.text('MM', 2);
  w.u16(42);
  w.u32(8);
  // IFD0 at 8: four entries, ends at 62.
  w.u16(4);
  w.entry(0x0112, 3, 1, 6 << 16);
  w.entry(0x013b, 2, 8, 62);
  w.entry(0x8769, 4, 1, 70);
  w.entry(0x8825, 4, 1, 96);
  w.u32(0);
  w.text('Seamus', 8); // 62..70
  // Exif IFD at 70: one entry, ends at 88.
  w.u16(1);
  w.entry(0xa431, 2, 8, 88);
  w.u32(0);
  w.text('SN12345', 8); // 88..96
  // GPS IFD at 96: two entries, ends at 126.
  w.u16(2);
  w.entry(0x0001, 2, 2, 0x4e000000);
  w.entry(0x0002, 5, 3, 126);
  w.u32(0);
  for (const [num, den] of [
    [51, 1],
    [30, 1],
    [0, 1],
  ] as const) {
    w.u32(num);
    w.u32(den);
  }
  return w.bytes;
}

function segment(marker: number, payload: number[]): number[] {
  const length = payload.length + 2;
  return [0xff, marker, (length >> 8) & 0xff, length & 0xff, ...payload];
}

function ascii(s: string): number[] {
  return [...s].map((c) => c.charCodeAt(0));
}

function jpeg(): Uint8Array {
  return Uint8Array.from([
    0xff,
    0xd8,
    ...segment(0xe1, [...ascii('Exif\0\0'), ...exifBlock()]),
    ...segment(0xe1, ascii('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta><dc:creator>Me</dc:creator></x:xmpmeta>')),
    ...segment(0xfe, ascii('a comment')),
    ...segment(0xe2, ascii('ICC_PROFILE\0kept')),
    0xff,
    0xda,
    0x00,
    0x02,
    0x11,
    0x22,
    0xff,
    0xd9,
  ]);
}

describe('findPersonalMetadata', () => {
  it('finds the position, the artist, the serial number and the XMP creator', () => {
    const found = findPersonalMetadata(jpeg());
    expect(found).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ what: 'GPS position' }),
        { what: 'Artist', value: 'Seamus' },
        { what: 'Camera serial number', value: 'SN12345' },
        { what: 'XMP creator', value: null },
      ]),
    );
  });

  it('finds nothing in a photo without them', () => {
    expect(findPersonalMetadata(Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 0, 2, 0xff, 0xd9]))).toEqual([]);
  });
});

describe('stripJpegPersonalMetadata', () => {
  it('leaves nothing personal, and keeps the orientation and the colour profile', () => {
    const stripped = stripJpegPersonalMetadata(jpeg());
    expect(stripped).not.toBeNull();
    expect(findPersonalMetadata(stripped!)).toEqual([]);
    const exif = readExifAt(stripped!, scanJpeg(stripped!).exifBase);
    expect(exif.orientation).toBe(6);
    expect(exif.gps).toBeNull();
    const text = new TextDecoder('latin1').decode(stripped!);
    expect(text).toContain('ICC_PROFILE');
    expect(text).not.toContain('Seamus');
    expect(text).not.toContain('a comment');
    // The picture's own data is untouched.
    expect([...stripped!.slice(-6)]).toEqual([0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9].slice(-6));
  });

  it('does not rewrite what is not a JPEG', () => {
    expect(stripJpegPersonalMetadata(Uint8Array.from(ascii('II*\0')))).toBeNull();
  });
});
