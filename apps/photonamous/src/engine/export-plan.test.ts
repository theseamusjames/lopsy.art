import { describe, expect, it } from 'vitest';
import type { ExportOptions } from './develop-engine-api';
import { PICTURE_16, PICTURE_8, PICTURE_HDR } from './encode/encode-worker-protocol';
import {
  ADOBE_RGB,
  DISPLAY_P3,
  EXPORT_STRIP_BYTES,
  HDR_PEAK,
  PRINT_SPACE_NEEDS_FLOAT,
  REC2020,
  ROMM,
  SRGB,
  canvasMime,
  canvasSpaceFor,
  chooseTiledExport,
  cropRefusal,
  eightBitRefusal,
  encodedAs,
  exportPhotoSize,
  gamutWarningCode,
  pixelSpaceOf,
  printSpaceRefusal,
  reducedNote,
  spaceCode,
  stripsOf,
  tiledFile,
  tiledRefusal,
} from './export-plan';

describe('colour spaces', () => {
  it('codes each export space as the engine numbers them, sRGB by default', () => {
    expect(spaceCode(undefined)).toBe(SRGB);
    expect(spaceCode('srgb')).toBe(SRGB);
    expect(spaceCode('display-p3')).toBe(DISPLAY_P3);
    expect(spaceCode('rec2020')).toBe(REC2020);
    expect(spaceCode('adobe-rgb')).toBe(ADOBE_RGB);
    expect(spaceCode('prophoto')).toBe(ROMM);
  });

  it('refuses Rec. 2020 and ProPhoto in 8 bits only', () => {
    expect(eightBitRefusal(SRGB)).toBeNull();
    expect(eightBitRefusal(DISPLAY_P3)).toBeNull();
    expect(eightBitRefusal(ADOBE_RGB)).toBeNull();
    expect(eightBitRefusal(REC2020)).toMatch(/16-bit/);
    expect(eightBitRefusal(ROMM)).toMatch(/bands/);
  });

  it('refuses the print spaces without the working space', () => {
    expect(printSpaceRefusal(ADOBE_RGB, false)).toBe(PRINT_SPACE_NEEDS_FLOAT);
    expect(printSpaceRefusal(ROMM, false)).toBe(PRINT_SPACE_NEEDS_FLOAT);
    expect(printSpaceRefusal(ADOBE_RGB, true)).toBeNull();
    expect(printSpaceRefusal(DISPLAY_P3, false)).toBeNull();
  });

  it('draws a Display P3 file on a P3 canvas and every other on an sRGB one', () => {
    expect(canvasSpaceFor(DISPLAY_P3)).toBe('display-p3');
    expect(canvasSpaceFor(ADOBE_RGB)).toBe('srgb');
    expect(canvasSpaceFor(SRGB)).toBe('srgb');
  });

  it('holds sRGB numbers without the working space, the file’s space with it', () => {
    expect(pixelSpaceOf(REC2020, true)).toBe(REC2020);
    expect(pixelSpaceOf(REC2020, false)).toBe(SRGB);
  });

  it('warns of the gamut only for the spaces a screen shows less than, and only with the working space', () => {
    expect(gamutWarningCode('srgb', true)).toBe(SRGB);
    expect(gamutWarningCode('display-p3', true)).toBe(DISPLAY_P3);
    expect(gamutWarningCode('adobe-rgb', true)).toBe(ADOBE_RGB);
    expect(gamutWarningCode('rec2020', true)).toBe(-1);
    expect(gamutWarningCode('prophoto', true)).toBe(-1);
    expect(gamutWarningCode('srgb', false)).toBe(-1);
    expect(gamutWarningCode(null, true)).toBe(-1);
  });
});

describe('the browser’s encodes', () => {
  it('encodes PNG, WebP and JPEG by their types', () => {
    expect(canvasMime('png')).toBe('image/png');
    expect(canvasMime('webp')).toBe('image/webp');
    expect(canvasMime('jpeg')).toBe('image/jpeg');
    expect(canvasMime('hdr-jpeg')).toBe('image/jpeg');
  });

  it('refuses a PNG the browser gave for a WebP it cannot write', () => {
    expect(() => encodedAs(new Blob([], { type: 'image/png' }), 'image/webp')).toThrow();
    const webp = new Blob([], { type: 'image/webp' });
    expect(encodedAs(webp, 'image/webp')).toBe(webp);
  });
});

describe('exportPhotoSize', () => {
  const image = { width: 4000, height: 3000 };

  it('makes a TIFF at the document’s size whatever is asked', () => {
    expect(exportPhotoSize({ format: 'tiff', size: { width: 10, height: 10 }, maxSize: 100 }, image)).toEqual(image);
  });

  it('takes the size asked for, else the document limited to the long edge', () => {
    expect(exportPhotoSize({ format: 'jpeg', size: { width: 8000, height: 6000 } }, image)).toEqual({ width: 8000, height: 6000 });
    expect(exportPhotoSize({ format: 'jpeg', maxSize: 2000 }, image)).toEqual({ width: 2000, height: 1500 });
    expect(exportPhotoSize({ format: 'png' }, image)).toEqual(image);
  });
});

describe('cropRefusal', () => {
  const crop = { x: 0, y: 0, width: 100, height: 100 };
  const size = { width: 1000, height: 1000 };

  it('lets an unframed JPEG or 8-bit PNG of a given size be cropped', () => {
    expect(cropRefusal({ format: 'jpeg', size, crop })).toBeNull();
    expect(cropRefusal({ format: 'png', pngDepth: 8, size, crop })).toBeNull();
    expect(cropRefusal({ format: 'tiff' })).toBeNull();
  });

  it('refuses a crop without a size, of another format, or in a frame', () => {
    expect(cropRefusal({ format: 'jpeg', crop })).not.toBeNull();
    expect(cropRefusal({ format: 'png', size, crop })).not.toBeNull();
    expect(cropRefusal({ format: 'webp', size, crop })).not.toBeNull();
    const frame = { width: 1, height: 1 } as unknown as NonNullable<ExportOptions['frame']>;
    expect(cropRefusal({ format: 'jpeg', size, crop, frame })).not.toBeNull();
  });
});

describe('chooseTiledExport', () => {
  const own = { width: 12000, height: 8000 };
  const image = { width: 6000, height: 4000 };

  it('tiles an export larger than the held image, at the photo’s own size', () => {
    expect(chooseTiledExport({ format: 'tiff' }, own, image, true)).toMatchObject({ kind: 'tiles', out: own });
    expect(chooseTiledExport({ format: 'jpeg' }, own, image, true)).toMatchObject({ kind: 'tiles', out: own });
    expect(chooseTiledExport({ format: 'jpeg', maxSize: 9000 }, own, image, true)).toMatchObject({ kind: 'tiles', out: { width: 9000, height: 6000 } });
  });

  it('makes an export no larger than the held image without tiles, at the reduced size', () => {
    const options: ExportOptions = { format: 'jpeg', size: { width: 3000, height: 2000 }, reducedSize: { width: 1500, height: 1000 } };
    const choice = chooseTiledExport(options, own, image, true);
    expect(choice.kind).toBe('whole');
    expect(choice.reduced.size).toEqual({ width: 1500, height: 1000 });
  });

  it('drops the size for a null reduced size and keeps the options for none', () => {
    const sized: ExportOptions = { format: 'jpeg', size: { width: 3000, height: 2000 }, reducedSize: null };
    expect(chooseTiledExport(sized, own, image, true).reduced.size).toBeUndefined();
    const plain: ExportOptions = { format: 'jpeg', maxSize: 1000 };
    expect(chooseTiledExport(plain, own, image, true).reduced).toBe(plain);
  });

  it('tiles an HDR file only at the photo’s own size and with the working space', () => {
    expect(chooseTiledExport({ format: 'hdr-png' }, own, image, true).kind).toBe('tiles');
    expect(chooseTiledExport({ format: 'hdr-png' }, own, image, false).kind).toBe('whole');
    expect(chooseTiledExport({ format: 'hdr-jpeg', maxSize: 9000 }, own, image, true).kind).toBe('whole');
  });
});

describe('reducedNote', () => {
  it('says why the export was made smaller, and at what size', () => {
    const own = { width: 12000, height: 8000 };
    const made = { width: 6000, height: 4000 };
    expect(reducedNote(own, made, 'settings', null)).toBe(
      'This photo could not be exported at its full size of 12000 × 8000 a part at a time with these settings, so it was exported at 6000 × 4000.',
    );
    expect(reducedNote(own, made, 'failed', new Error('out of memory'))).toContain('(out of memory)');
  });
});

describe('tiledFile', () => {
  const whole = { width: 12000, height: 8000 };

  it('assembles a TIFF and a 16-bit PNG at the whole size in the encoder', () => {
    expect(tiledFile({ format: 'tiff' }, whole, whole, REC2020)).toEqual({ isPng16: false, pictures: [{ kind: PICTURE_16, value: REC2020 }], usesCanvas: false });
    expect(tiledFile({ format: 'png' }, whole, whole, SRGB)).toEqual({ isPng16: true, pictures: [{ kind: PICTURE_16, value: SRGB }], usesCanvas: false });
  });

  it('draws an 8-bit file and a PNG at another size on the canvas', () => {
    expect(tiledFile({ format: 'png' }, { width: 9000, height: 6000 }, whole, SRGB)).toEqual({ isPng16: false, pictures: [], usesCanvas: true });
    expect(tiledFile({ format: 'png', pngDepth: 8 }, whole, whole, SRGB).usesCanvas).toBe(true);
    expect(tiledFile({ format: 'jpeg' }, whole, whole, SRGB)).toEqual({ isPng16: false, pictures: [], usesCanvas: true });
    expect(tiledFile({ format: 'webp' }, whole, whole, SRGB).usesCanvas).toBe(true);
  });

  it('holds the HDR picture, and for a gain-map JPEG the 8-bit one beside it and the canvas for its base', () => {
    expect(tiledFile({ format: 'hdr-png' }, whole, whole, SRGB)).toEqual({ isPng16: false, pictures: [{ kind: PICTURE_HDR, value: HDR_PEAK }], usesCanvas: false });
    expect(tiledFile({ format: 'hdr-jpeg' }, whole, whole, SRGB)).toEqual({
      isPng16: false,
      pictures: [
        { kind: PICTURE_HDR, value: HDR_PEAK },
        { kind: PICTURE_8, value: 0 },
      ],
      usesCanvas: true,
    });
  });
});

describe('tiledRefusal', () => {
  it('refuses the print spaces first without the working space, then 8-bit files in the wide spaces', () => {
    expect(tiledRefusal('tiff', { isPng16: false }, ROMM, false)).toBe(PRINT_SPACE_NEEDS_FLOAT);
    expect(tiledRefusal('tiff', { isPng16: false }, ROMM, true)).toBeNull();
    expect(tiledRefusal('jpeg', { isPng16: false }, REC2020, true)).toMatch(/16-bit/);
    expect(tiledRefusal('png', { isPng16: true }, REC2020, true)).toBeNull();
    expect(tiledRefusal('png', { isPng16: false }, REC2020, true)).toMatch(/16-bit/);
    expect(tiledRefusal('hdr-png', { isPng16: false }, SRGB, true)).toBeNull();
  });
});

describe('stripsOf', () => {
  it('reads a picture in strips of whole rows of about the strip size, each placed where it lies in the whole', () => {
    const rect = { x: 10, y: 20, width: 100, height: 25 };
    const at = { x: 1000, y: 2000, width: 100, height: 25 };
    // 8 bytes a pixel of a 16-bit picture: 10 rows of 100 in 8000 bytes.
    const strips = stripsOf(rect, at, PICTURE_16, 8000);
    expect(strips.map((s) => s.rect)).toEqual([
      { x: 10, y: 20, width: 100, height: 10 },
      { x: 10, y: 30, width: 100, height: 10 },
      { x: 10, y: 40, width: 100, height: 5 },
    ]);
    expect(strips.map((s) => s.at.y)).toEqual([2000, 2010, 2020]);
    expect(strips.every((s) => s.at.x === 1000 && s.at.height === s.rect.height)).toBe(true);
  });

  it('reads at least a row at a time, and about 32 MB by default', () => {
    expect(stripsOf({ x: 0, y: 0, width: 10_000_000, height: 2 }, { x: 0, y: 0, width: 10_000_000, height: 2 }, PICTURE_HDR, 1)).toHaveLength(2);
    const [first] = stripsOf({ x: 0, y: 0, width: 8000, height: 6000 }, { x: 0, y: 0, width: 8000, height: 6000 }, PICTURE_8);
    expect(first?.rect.height).toBe(Math.floor(EXPORT_STRIP_BYTES / (8000 * 4)));
  });

  it('reads nothing of an empty rectangle', () => {
    expect(stripsOf({ x: 0, y: 0, width: 10, height: 0 }, { x: 0, y: 0, width: 10, height: 0 }, PICTURE_8)).toEqual([]);
  });
});
