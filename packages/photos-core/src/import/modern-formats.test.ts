import { describe, expect, it } from 'vitest';
import { BrowserCannotDecodeError, cannotDecodeSentence, noPreviewNote } from './browser-decode';
import { IMPORTABLE_MIME_TYPES, MIME_TYPES, detectFormat } from './detect-format';
import { readMetadata } from './exif';
import { heifFormat, heifHdrTransfer, heifNeedsWideDecode, heifOrientation, readHeif } from './heif';
import { inspectImage } from './inspect';
import { readJxl } from './jxl';
import { renderImportPreviews } from './render-previews';
import {
  buildHeif,
  buildJpeg,
  buildJxlCodestream,
  buildJxlContainer,
  buildTiff,
  type HeifItemSpec,
  heifExifItem,
  heifProperty,
  isoBox,
  isoFullBox,
} from './test-support/builders';
import { CAMERA_AVIF, JXL, P3_10BIT_AVIF } from './test-support/modern-fixtures';
import type { EmbeddedPreview, PreviewRenderer } from './types';

const SIZES = { thumb: 512, screen: 2048 };

/** An iPhone's EXIF: camera, capture time with offset, exposure, and orientation 6 (which a HEIF also says with irot). */
function iphoneExif(orientation = 6, thumbnail?: Uint8Array): Uint8Array {
  return buildTiff(
    {
      entries: [
        { tag: 0x010f, ascii: 'Apple' },
        { tag: 0x0110, ascii: 'iPhone 17 Pro' },
        { tag: 0x0112, type: 3, values: [orientation] },
        {
          tag: 0x8769,
          ifds: [
            {
              entries: [
                { tag: 0x829a, type: 5, rationals: [[1, 120]] },
                { tag: 0x829d, type: 5, rationals: [[178, 100]] },
                { tag: 0x8827, type: 3, values: [64] },
                { tag: 0x9003, ascii: '2026:10:03 09:41:00' },
                { tag: 0x9011, ascii: '+02:00' },
                { tag: 0x920a, type: 5, rationals: [[676, 100]] },
                { tag: 0xa434, ascii: 'iPhone 17 Pro back triple camera 6.765mm f/1.78' },
              ],
            },
          ],
        },
      ],
      next: thumbnail ? { entries: [{ tag: 0x0103, type: 3, values: [6] }, { tag: 0x0201, blob: thumbnail }, { tag: 0x0202, type: 4, values: [thumbnail.length] }] } : undefined,
    },
    false,
  );
}

/** An iPhone-like HEIC: a 'grid' primary of HEVC tiles, 4032 x 3024 turned by irot 3, with EXIF and an HEVC thumbnail. */
function iphoneHeic(options: { thumbnail?: Uint8Array; exifThumb?: Uint8Array; jpegThumb?: Uint8Array } = {}): Uint8Array {
  const items: HeifItemSpec[] = [
    { id: 1, type: 'grid', data: new Uint8Array([0, 0, 1, 1, 0x0f, 0xc0, 0x0b, 0xd0]), inIdat: true, properties: [heifProperty.ispe(4032, 3024), heifProperty.nclx(12, 13, 6), heifProperty.irot(3)] },
    { id: 2, type: 'hvc1', data: new Uint8Array(40), properties: [heifProperty.hvcC(8), heifProperty.ispe(512, 512)] },
    { id: 3, type: 'Exif', data: heifExifItem(iphoneExif(6, options.exifThumb)), split: true },
    { id: 4, type: 'hvc1', data: new Uint8Array(30), properties: [heifProperty.ispe(320, 240), heifProperty.irot(3)] },
  ];
  const refs: Record<string, number[][]> = { dimg: [[1, 2]], cdsc: [[3, 1]], thmb: [[4, 1]] };
  if (options.jpegThumb) {
    items.push({ id: 5, type: 'jpeg', data: options.jpegThumb, properties: [heifProperty.ispe(320, 240)] });
    refs.thmb?.push([5, 1]);
  }
  return buildHeif({ major: 'heic', compatible: ['mif1', 'MiHE', 'MiPr', 'miaf', 'MiHB', 'heic'], primary: 1, items, refs });
}

describe('AVIF, HEIC/HEIF and JPEG XL are told by their bytes', () => {
  const primary = (type: string) => [{ id: 1, type, data: new Uint8Array(8), properties: [heifProperty.ispe(8, 6)] }];

  it('an AVIF by its avif or avis brand, as the major brand or a compatible one', () => {
    expect(detectFormat(buildHeif({ major: 'avif', compatible: ['mif1', 'miaf'], primary: 1, items: primary('av01') }))).toBe('avif');
    expect(detectFormat(buildHeif({ major: 'avis', compatible: ['msf1'], primary: 1, items: primary('av01') }))).toBe('avif');
    expect(detectFormat(buildHeif({ major: 'mif1', compatible: ['avif'], primary: 1, items: primary('av01') }))).toBe('avif');
    expect(detectFormat(CAMERA_AVIF)).toBe('avif');
    expect(detectFormat(P3_10BIT_AVIF)).toBe('avif');
  });

  it('a HEIC by its heic, heix or other HEVC brand; a HEIF of brand mif1 by its primary item', () => {
    for (const brand of ['heic', 'heix', 'hevc', 'heim', 'heis']) {
      expect(detectFormat(buildHeif({ major: brand, compatible: ['mif1'], primary: 1, items: primary('hvc1') }))).toBe('heic');
    }
    expect(detectFormat(iphoneHeic())).toBe('heic');
    // A Canon HIF says heix; a generic HEIF only mif1 or heif, and its primary item says what it holds.
    expect(detectFormat(buildHeif({ major: 'mif1', compatible: ['heif'], primary: 1, items: primary('hvc1') }))).toBe('heic');
    expect(detectFormat(buildHeif({ major: 'mif1', compatible: ['miaf'], primary: 1, items: primary('av01') }))).toBe('avif');
    expect(detectFormat(buildHeif({ major: 'heif', primary: 1, items: primary('jpeg') }))).toBe('heic');
  });

  it('turns away ISO media files that are not HEIF pictures: a Canon CR3, an MP4, a QuickTime movie', () => {
    expect(heifFormat(isoBox('ftyp', [...'crx '].map((c) => c.charCodeAt(0)), [0, 0, 0, 1], [...'crx isom'].map((c) => c.charCodeAt(0))))).toBeNull();
    expect(detectFormat(isoBox('ftyp', [...'isom'].map((c) => c.charCodeAt(0)), [0, 0, 2, 0], [...'isomiso2mp41'].map((c) => c.charCodeAt(0))))).toBeNull();
    expect(detectFormat(isoBox('ftyp', [...'qt  '].map((c) => c.charCodeAt(0)), [0, 0, 0, 0]))).toBeNull();
    // A truncated ftyp, or one that claims to be huge, is not read.
    expect(detectFormat(Uint8Array.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76]))).toBeNull();
  });

  it('a JPEG XL by its bare codestream or its box container', () => {
    expect(detectFormat(buildJxlCodestream({ width: 40, height: 30 }))).toBe('jxl');
    expect(detectFormat(buildJxlContainer(buildJxlCodestream({ width: 40, height: 30 })))).toBe('jxl');
    expect(detectFormat(JXL)).toBe('jxl');
  });

  it('names each with its MIME type, and a file picker offers them and HEIF', () => {
    expect(MIME_TYPES.avif).toBe('image/avif');
    expect(MIME_TYPES.heic).toBe('image/heic');
    expect(MIME_TYPES.jxl).toBe('image/jxl');
    for (const type of ['image/avif', 'image/heic', 'image/heif', 'image/jxl']) expect(IMPORTABLE_MIME_TYPES).toContain(type);
  });
});

describe('a HEIF file', () => {
  it("reads a real AVIF's EXIF, and its size and orientation from ispe and irot", () => {
    const metadata = readMetadata(CAMERA_AVIF);
    expect(metadata).toMatchObject({
      format: 'avif',
      mimeType: 'image/avif',
      // Stored 96 x 64, turned by a quarter: shown 64 x 96.
      width: 64,
      height: 96,
      orientation: 6,
      capturedAt: '2026-11-28T14:05:09-08:00',
      camera: { make: 'Google', model: 'Pixel 9 Pro' },
      exposure: { iso: 125, shutter: '1/250', aperture: 1.8, focalLength: 6.9 },
    });
    const heif = readHeif(CAMERA_AVIF);
    expect(heif).toMatchObject({ primaryType: 'av01', width: 96, height: 64, bitDepth: 8 });
    expect(heif && heifNeedsWideDecode(heif)).toBe(false);
  });

  it("reads a real 10-bit Display P3 AVIF's depth and colour, which ask for the wide decode", () => {
    const heif = readHeif(P3_10BIT_AVIF);
    expect(heif).toMatchObject({ width: 40, height: 24, bitDepth: 10, orientation: 1 });
    expect(heif?.colour).toEqual([{ kind: 'nclx', primaries: 12, transfer: 13, matrix: 1, fullRange: false }]);
    expect(heif && heifNeedsWideDecode(heif)).toBe(true);
    expect(heif && heifHdrTransfer(heif)).toBeNull();
    expect(readMetadata(P3_10BIT_AVIF)).toMatchObject({ format: 'avif', width: 40, height: 24, orientation: 1, camera: null, capturedAt: null });
  });

  it("reads an iPhone-like HEIC: the grid's size, irot over the EXIF's own orientation, EXIF in two extents", () => {
    const metadata = readMetadata(iphoneHeic());
    expect(metadata).toMatchObject({
      format: 'heic',
      mimeType: 'image/heic',
      width: 3024,
      height: 4032,
      orientation: 6,
      capturedAt: '2026-10-03T09:41:00+02:00',
      camera: { make: 'Apple', model: 'iPhone 17 Pro' },
      lens: 'iPhone 17 Pro back triple camera 6.765mm f/1.78',
      exposure: { iso: 64, shutter: '1/120', aperture: 1.8, focalLength: 6.8 },
    });
  });

  it("takes a grid's colour from its tiles when the grid itself says none, as an older iPhone's HEIC does", () => {
    // Seen on a real iPhone X file: `colr` (Display P3) on each tile, none on the grid.
    const grid = (gridProps: Uint8Array[], tileProps: Uint8Array[]) =>
      buildHeif({
        major: 'heic',
        compatible: ['mif1', 'heic'],
        primary: 1,
        items: [
          { id: 1, type: 'grid', data: new Uint8Array([0, 0, 1, 1, 0x0f, 0xc0, 0x0b, 0xd0]), inIdat: true, properties: [heifProperty.ispe(4032, 3024), ...gridProps] },
          { id: 2, type: 'hvc1', data: new Uint8Array(40), properties: [heifProperty.hvcC(8), heifProperty.ispe(512, 512), ...tileProps] },
          { id: 3, type: 'hvc1', data: new Uint8Array(40), properties: [heifProperty.hvcC(8), heifProperty.ispe(512, 512), ...tileProps] },
        ],
        refs: { dimg: [[1, 2, 3]] },
      });
    const onTiles = readHeif(grid([], [heifProperty.nclx(12, 13, 6)]));
    expect(onTiles?.colour).toEqual([{ kind: 'nclx', primaries: 12, transfer: 13, matrix: 6, fullRange: expect.any(Boolean) }]);
    expect(onTiles && heifNeedsWideDecode(onTiles)).toBe(true);
    expect(onTiles?.bitDepth).toBe(8);
    // The grid's own colour stands when it says one, whatever its tiles say.
    expect(readHeif(grid([heifProperty.nclx(1, 13, 6)], [heifProperty.nclx(12, 13, 6)]))?.colour).toMatchObject([{ primaries: 1 }]);
    // Neither says: none, and the plain decode.
    const none = readHeif(grid([], []));
    expect(none?.colour).toEqual([]);
    expect(none && heifNeedsWideDecode(none)).toBe(false);
  });

  it('takes the orientation from irot and imir, not from the EXIF, which browsers do not apply to a HEIF', () => {
    const file = (properties: Uint8Array[], exifOrientation: number) =>
      buildHeif({
        major: 'avif',
        compatible: ['mif1'],
        primary: 1,
        items: [
          { id: 1, type: 'av01', data: new Uint8Array(8), properties: [heifProperty.ispe(300, 200), ...properties] },
          { id: 2, type: 'Exif', data: heifExifItem(iphoneExif(exifOrientation)) },
        ],
        refs: { cdsc: [[2, 1]] },
      });
    expect(readMetadata(file([], 6))).toMatchObject({ orientation: 1, width: 300, height: 200 });
    expect(readMetadata(file([heifProperty.irot(1)], 1))).toMatchObject({ orientation: 8, width: 200, height: 300 });
    expect(readMetadata(file([heifProperty.irot(2)], 1))).toMatchObject({ orientation: 3, width: 300, height: 200 });
    expect(readMetadata(file([heifProperty.imir(1)], 1))).toMatchObject({ orientation: 2 });
    expect(readMetadata(file([heifProperty.irot(3), heifProperty.imir(0)], 1))).toMatchObject({ orientation: 7, width: 200, height: 300 });
  });

  it('composes rotation then mirroring as EXIF orientations', () => {
    expect([0, 1, 2, 3].map((angle) => heifOrientation(angle, null))).toEqual([1, 8, 3, 6]);
    expect([0, 1, 2, 3].map((angle) => heifOrientation(angle, 0))).toEqual([4, 5, 2, 7]);
    expect([0, 1, 2, 3].map((angle) => heifOrientation(angle, 1))).toEqual([2, 7, 4, 5]);
  });

  it('crops the size to the clean aperture', () => {
    const file = buildHeif({
      major: 'avif',
      primary: 1,
      items: [{ id: 1, type: 'av01', data: new Uint8Array(4), properties: [heifProperty.ispe(4096, 3072), heifProperty.clap(4000, 3000)] }],
    });
    expect(readMetadata(file)).toMatchObject({ width: 4000, height: 3000 });
  });

  it('reads the bit depth from pixi, else av1C or hvcC, and HDR transfers from nclx', () => {
    const avif = (properties: Uint8Array[]) =>
      readHeif(buildHeif({ major: 'avif', primary: 1, items: [{ id: 1, type: 'av01', data: new Uint8Array(4), properties: [heifProperty.ispe(4, 4), ...properties] }] }));
    expect(avif([heifProperty.av1C(12)])?.bitDepth).toBe(12);
    expect(avif([heifProperty.pixi(10, 10, 10), heifProperty.av1C(8)])?.bitDepth).toBe(10);
    expect(avif([heifProperty.hvcC(10)])?.bitDepth).toBe(10);
    const pq = avif([heifProperty.av1C(10), heifProperty.nclx(9, 16, 9)]);
    expect(pq && heifHdrTransfer(pq)).toBe('pq');
    const hlg = avif([heifProperty.nclx(9, 18, 9)]);
    expect(hlg && heifHdrTransfer(hlg)).toBe('hlg');
    expect(hlg && heifNeedsWideDecode(hlg)).toBe(true);
    // An ICC profile's gamut is not read here: the wide decode keeps whatever it holds.
    const icc = avif([heifProperty.icc(new Uint8Array(128))]);
    expect(icc?.colour[0]?.kind).toBe('icc');
    expect(icc && heifNeedsWideDecode(icc)).toBe(true);
  });

  it('survives damaged input: a truncated file, a lying iloc, a missing meta box', () => {
    const whole = iphoneHeic();
    for (const cut of [20, 40, 100, 200, whole.length - 10]) {
      expect(() => readMetadata(whole.subarray(0, cut))).not.toThrow();
      expect(() => inspectImage(whole.subarray(0, cut))).not.toThrow();
    }
    // An EXIF item of 60,000 extents, each the whole file (length 0), is not copied 60,000 times.
    const ascii = (t: string) => [...t].map((c) => c.charCodeAt(0));
    const count = 60_000;
    const extents = new Uint8Array(count * 8);
    const iloc = isoFullBox('iloc', 0, 0, [0x44, 0x00], [0, 1], [0, 2], [0, 0], [count >> 8, count & 0xff], extents);
    const infes = [isoFullBox('infe', 2, 0, [0, 1], [0, 0], ascii('hvc1'), [0]), isoFullBox('infe', 2, 0, [0, 2], [0, 0], ascii('Exif'), [0])];
    const meta = isoFullBox('meta', 0, 0, isoFullBox('pitm', 0, 0, [0, 1]), iloc, isoFullBox('iinf', 0, 0, [0, 2], ...infes));
    const greedy = new Uint8Array([...isoBox('ftyp', ascii('heic'), [0, 0, 0, 0]), ...meta]);
    expect(readHeif(greedy)).toMatchObject({ primaryType: 'hvc1', exif: null });
    const metaless = isoBox('ftyp', [...'heic'].map((c) => c.charCodeAt(0)), [0, 0, 0, 0], [...'mif1heic'].map((c) => c.charCodeAt(0)));
    expect(readMetadata(metaless)).toMatchObject({ format: 'heic', width: null, height: null, orientation: 1, camera: null });
  });
});

describe('a JPEG XL file', () => {
  it("reads a real codestream's size", () => {
    expect(readJxl(JXL)).toEqual({ width: 40, height: 24, orientation: 1, exif: null });
    expect(readMetadata(JXL)).toMatchObject({ format: 'jxl', mimeType: 'image/jxl', width: 40, height: 24, orientation: 1 });
  });

  it("reads the size header's sizes and ratios, and the orientation the decoder applies", () => {
    expect(readJxl(buildJxlCodestream({ width: 6000, height: 4000 }))).toMatchObject({ width: 6000, height: 4000 });
    // Ratio 4 is 3:2.
    expect(readJxl(buildJxlCodestream({ width: 0, height: 4000, ratio: 4 }))).toMatchObject({ width: 6000, height: 4000 });
    expect(readMetadata(buildJxlCodestream({ width: 6000, height: 4000, orientation: 6 }))).toMatchObject({ width: 4000, height: 6000, orientation: 6 });
  });

  it("reads a container's Exif box, and its codestream from jxlc or a first jxlp", () => {
    const exif = iphoneExif(1);
    for (const partial of [false, true]) {
      const file = buildJxlContainer(buildJxlCodestream({ width: 4032, height: 3024, orientation: 8 }), { exif, partial });
      expect(readMetadata(file)).toMatchObject({
        format: 'jxl',
        width: 3024,
        height: 4032,
        orientation: 8,
        camera: { make: 'Apple', model: 'iPhone 17 Pro' },
        capturedAt: '2026-10-03T09:41:00+02:00',
      });
    }
  });

  it('survives damaged input', () => {
    const whole = buildJxlContainer(buildJxlCodestream({ width: 400, height: 300 }), { exif: iphoneExif(1) });
    for (let cut = 2; cut < whole.length; cut += 7) expect(() => readMetadata(whole.subarray(0, cut))).not.toThrow();
    expect(readJxl(Uint8Array.from([0xff, 0x0a]))).toEqual({ width: null, height: null, orientation: 1, exif: null });
  });
});

describe('previews of AVIF, HEIC and JPEG XL', () => {
  const blobText = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());

  it('is the AVIF itself, with its rotation left to the browser', async () => {
    const preview = inspectImage(CAMERA_AVIF)?.preview;
    expect(preview).toMatchObject({ width: 64, height: 96, orientation: 1 });
    expect(preview?.blob.type).toBe('image/avif');
    expect(preview?.fallback).toBeUndefined();
    expect(await blobText(preview?.blob ?? new Blob())).toEqual(CAMERA_AVIF);
  });

  it("is a HEIC itself, with its JPEG thumbnail item to fall back on, turned by the photo's orientation", async () => {
    const thumb = buildJpeg({ width: 320, height: 240 });
    const preview = inspectImage(iphoneHeic({ jpegThumb: thumb }))?.preview;
    expect(preview).toMatchObject({ width: 3024, height: 4032, orientation: 1 });
    expect(preview?.blob.type).toBe('image/heic');
    expect(preview?.fallback).toMatchObject({ width: 320, height: 240, orientation: 6 });
    expect(await blobText(preview?.fallback?.blob ?? new Blob())).toEqual(thumb);
  });

  it("falls back on a HEIC's EXIF thumbnail when it holds no JPEG item, and on nothing when it has neither", () => {
    const thumb = buildJpeg({ width: 160, height: 120 });
    expect(inspectImage(iphoneHeic({ exifThumb: thumb }))?.preview?.fallback).toMatchObject({ width: 160, height: 120, orientation: 6 });
    expect(inspectImage(iphoneHeic())?.preview?.fallback).toBeUndefined();
  });

  it('is the JPEG XL itself', () => {
    const preview = inspectImage(buildJxlCodestream({ width: 600, height: 400, orientation: 6 }))?.preview;
    expect(preview).toMatchObject({ width: 400, height: 600, orientation: 1 });
    expect(preview?.blob.type).toBe('image/jxl');
  });
});

describe('rendering the import previews', () => {
  const rendered = { blob: new Blob(['jpeg'], { type: 'image/jpeg' }), width: 10, height: 10 };
  const renderer = (decodes: (blob: Blob) => boolean, error: (blob: Blob) => Error): PreviewRenderer & { seen: string[] } => {
    const seen: string[] = [];
    return {
      seen,
      render: async (blob) => {
        seen.push(blob.type);
        if (!decodes(blob)) throw error(blob);
        return rendered;
      },
    };
  };
  const heic: EmbeddedPreview = {
    blob: new Blob([], { type: 'image/heic' }),
    width: 3,
    height: 4,
    orientation: 1,
    fallback: { blob: new Blob([], { type: 'image/jpeg' }), width: 4, height: 3, orientation: 6 },
  };

  it('renders the file itself where the browser decodes it (Safari and a HEIC)', async () => {
    const r = renderer(() => true, () => new Error('no'));
    expect(await renderImportPreviews(r, heic, 'heic', SIZES)).toEqual({ thumb: rendered, screen: rendered, note: null });
    // The thumbnail is made from the screen preview's JPEG, not by decoding the photo again.
    expect(r.seen).toEqual(['image/heic', 'image/jpeg']);
  });

  it('renders the fallback where it cannot', async () => {
    const r = renderer((blob) => blob.type === 'image/jpeg', () => new BrowserCannotDecodeError('heic'));
    expect(await renderImportPreviews(r, heic, 'heic', SIZES)).toEqual({ thumb: rendered, screen: rendered, note: null });
  });

  it('imports without a preview, saying why, when the browser cannot decode the file and there is no fallback', async () => {
    const r = renderer(() => false, () => new BrowserCannotDecodeError('jxl'));
    const jxl: EmbeddedPreview = { blob: new Blob([], { type: 'image/jxl' }), width: 1, height: 1, orientation: 1 };
    const out = await renderImportPreviews(r, jxl, 'jxl', SIZES);
    expect(out).toEqual({ thumb: null, screen: null, note: { code: 'no-preview', format: 'jxl', message: noPreviewNote('jxl') } });
    expect(out.note?.message).toBe('Imported without a preview: this browser cannot open JPEG XL photos');
    const none = await renderImportPreviews(renderer(() => false, () => new BrowserCannotDecodeError('heic')), { ...heic, fallback: undefined }, 'heic', SIZES);
    expect(none.note?.message).toBe('Imported without a preview: this browser cannot open HEIC photos');
  });

  it("keeps the renderer's own message for any other failure", async () => {
    const r = renderer(() => false, () => new Error('Out of memory'));
    const jpeg: EmbeddedPreview = { blob: new Blob([], { type: 'image/jpeg' }), width: 1, height: 1, orientation: 1 };
    expect((await renderImportPreviews(r, jpeg, 'jpeg', SIZES)).note?.message).toBe('Preview not rendered: Out of memory');
    expect(cannotDecodeSentence('avif')).toBe('This browser cannot open AVIF photos');
  });
});
