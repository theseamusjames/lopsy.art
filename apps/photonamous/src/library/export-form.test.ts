import { describe, expect, it } from 'vitest';
import { DEFAULT_EXPORT_SETTINGS } from '@lopsy/photos-core/export/settings';
import { DEFAULT_WATERMARK, WATERMARK_PLACES } from '@lopsy/photos-core/export/watermark';
import {
  COLOR_SPACE_WORDS,
  HDR_FORMATS,
  SHARPEN_FOR_WORDS,
  colorSpaceNote,
  WATERMARK_PLACE_WORDS,
  gamutWarningLabel,
  gamutWarningTarget,
  gamutWarningUnavailable,
  gamutWarningWords,
  keptWatermark,
  previewLongEdge,
  sharpenFor,
  watermarkChoicesKey,
  watermarkNote,
  HDR_FORMAT_WORDS,
  deviceSizeNote,
  estimateExportBytes,
  exportFileSizes,
  failureLines,
  fitExportChoices,
  framedDeviceNote,
  fixedColorWords,
  hdrUnavailableReason,
  isOriginalSize,
  locationKept,
  offeredColorSpaces,
  problemGroup,
  sizeChoicesFor,
  sizeModeOf,
  sizesLine,
  webpUnavailableReason,
  EXPORT_SETTING_FIELDS,
  drawsInPreview,
  exportPreviewKey,
} from './export-form';
import type { ExportSettings } from '@lopsy/photos-core/export/settings';
import { DEFAULT_SHARPEN } from '@lopsy/photos-core/export/sharpen';
import { DEFAULT_FRAME } from '@lopsy/photos-core/export/frame';
import { readId } from '@lopsy/photos-core/core/id';
import type { VersionId } from '@lopsy/photos-core/library/types';

describe('exportPreviewKey', () => {
  /** A changed value for every setting: the type lists every field, so a new one must be added here. */
  const CHANGED: { readonly [K in keyof ExportSettings]-?: ExportSettings[K] } = {
    format: 'tiff',
    colorSpace: 'display-p3',
    quality: 0.5,
    size: { mode: 'long', px: 1000 },
    allowEnlarge: true,
    pngDepth: 8,
    zip: false,
    frame: { ...DEFAULT_FRAME, background: '#000000' },
    sharpen: DEFAULT_SHARPEN,
    watermark: { ...DEFAULT_WATERMARK, enabled: true, text: '© Ada' },
    metadata: 'none',
    removeLocation: false,
    fileNameTemplate: '{name}-web',
    copyright: '© Ada',
    creator: 'Ada',
  };
  const DRAWN = new Set(['format', 'size', 'allowEnlarge', 'frame', 'sharpen', 'watermark']);
  const base = exportPreviewKey(DEFAULT_EXPORT_SETTINGS, 'fit', null);

  it('classifies every setting, and nothing else', () => {
    expect([...EXPORT_SETTING_FIELDS].sort()).toEqual(Object.keys(CHANGED).sort());
  });

  it.each(Object.keys(CHANGED) as (keyof ExportSettings)[])('%s: renders again exactly when the setting draws', (field) => {
    const changed = { ...DEFAULT_EXPORT_SETTINGS, [field]: CHANGED[field] };
    expect(exportPreviewKey(changed, 'fit', null) !== base).toBe(DRAWN.has(field));
    expect(drawsInPreview(field)).toBe(DRAWN.has(field));
  });

  it('follows the view and the gamut warning', () => {
    expect(exportPreviewKey(DEFAULT_EXPORT_SETTINGS, 'actual', null)).not.toBe(base);
    expect(exportPreviewKey(DEFAULT_EXPORT_SETTINGS, 'fit', 'srgb')).not.toBe(base);
  });

  it('ignores a watermark that marks nothing', () => {
    const blank = { ...DEFAULT_EXPORT_SETTINGS, watermark: { ...DEFAULT_WATERMARK, enabled: true, text: '  ' } };
    expect(exportPreviewKey(blank, 'fit', null)).toBe(base);
  });
});

/** The size and packing fields at their defaults, spread into settings. */
const EXTRAS = { size: { mode: 'original' as const }, allowEnlarge: false, pngDepth: 16 as const, zip: true };

describe('export form', () => {
  it('offers Rec. 2020 and ProPhoto for the 16-bit files only, Adobe RGB for every print file', () => {
    expect(offeredColorSpaces('tiff')).toEqual(['srgb', 'display-p3', 'adobe-rgb', 'rec2020', 'prophoto']);
    expect(offeredColorSpaces('png', 16)).toEqual(['srgb', 'display-p3', 'adobe-rgb', 'rec2020', 'prophoto']);
    expect(offeredColorSpaces('png', 8)).toEqual(['srgb', 'display-p3', 'adobe-rgb']);
    expect(offeredColorSpaces('jpeg')).toEqual(['srgb', 'display-p3', 'adobe-rgb']);
    expect(COLOR_SPACE_WORDS['adobe-rgb']).toBe('Adobe RGB (1998) compatible — for print');
    expect(COLOR_SPACE_WORDS.prophoto).toMatch(/^ProPhoto \(ROMM RGB\)/);
  });

  it('says under Colours why ProPhoto is not offered in 8 bits, and what a print space is for', () => {
    const eight = offeredColorSpaces('jpeg');
    expect(colorSpaceNote('jpeg', 'srgb', eight)).toMatch(/^ProPhoto and Rec. 2020 are for 16-bit files .* 8 bits show bands/);
    expect(colorSpaceNote('webp', 'srgb', offeredColorSpaces('webp'))).toMatch(/Adobe RGB \(1998\) compatible is for print, so JPEG, PNG and TIFF\.$/);
    expect(colorSpaceNote('tiff', 'srgb', offeredColorSpaces('tiff'))).toBeNull();
    expect(colorSpaceNote('jpeg', 'adobe-rgb', eight)).toMatch(/^Tagged with an Adobe RGB \(1998\) compatible profile/);
    expect(colorSpaceNote('tiff', 'prophoto', offeredColorSpaces('tiff'))).toMatch(/^Tagged with a ROMM RGB \(ProPhoto\) profile/);
    expect(colorSpaceNote('hdr-png', 'rec2020', ['rec2020'])).toBeNull();
  });

  it('says when the location will be kept', () => {
    expect(locationKept(DEFAULT_EXPORT_SETTINGS)).toBe(false);
    const keep = { ...DEFAULT_EXPORT_SETTINGS, metadata: 'all' as const, removeLocation: false };
    expect(locationKept(keep)).toBe(true);
    expect(locationKept({ ...keep, format: 'tiff' })).toBe(false);
    expect(locationKept({ ...keep, metadata: 'copyright' })).toBe(false);
  });
});

describe('WebP in the export form', () => {
  it('offers sRGB and Display P3, with quality, at any size', () => {
    expect(offeredColorSpaces('webp')).toEqual(['srgb', 'display-p3']);
    expect(fixedColorWords('webp')).toBeNull();
    expect(sizeChoicesFor('webp', 'long')).toEqual({ canChoose: true, offersEnlarge: true, note: null });
    expect(fitExportChoices({ ...DEFAULT_EXPORT_SETTINGS, format: 'webp', colorSpace: 'rec2020', ...EXTRAS }).colorSpace).toBe('srgb');
  });

  it('says why WebP is not offered only once the browser has said it cannot write it', () => {
    expect(webpUnavailableReason(null)).toBeNull();
    expect(webpUnavailableReason(true)).toBeNull();
    expect(webpUnavailableReason(false)).toBe('WebP is not offered: this browser cannot write WebP files.');
  });

  it('keeps the location, says a fixed size too large in Size, and estimates a file smaller than a JPEG', () => {
    const keep = { ...DEFAULT_EXPORT_SETTINGS, format: 'webp' as const, removeLocation: false };
    expect(locationKept(keep)).toBe(true);
    const huge = { ...keep, frame: { canvas: { width: 16384, height: 6000 }, background: '#ffffff', border: null } };
    expect(problemGroup(huge)).toBe('size');
    const photo = { width: 6000, height: 4000 };
    expect(estimateExportBytes([photo], { ...keep, ...EXTRAS })).toBeLessThan(estimateExportBytes([photo], { ...DEFAULT_EXPORT_SETTINGS, ...EXTRAS }));
  });
});

describe('HDR formats in the export form', () => {
  it('offers no choice of colours for an HDR file, and says what it is', () => {
    expect(offeredColorSpaces('hdr-png')).toEqual(['rec2020']);
    expect(offeredColorSpaces('hdr-jpeg')).toEqual(['srgb']);
    expect(fixedColorWords('hdr-png')).toBe('Rec. 2020, HDR (PQ)');
    expect(fixedColorWords('hdr-jpeg')).toBe('sRGB, with the HDR gain map');
    expect(fixedColorWords('jpeg')).toBeNull();
  });

  it('lists the gain-map JPEG first, each with words that promise nothing unchecked', () => {
    expect(HDR_FORMATS).toEqual(['hdr-jpeg', 'hdr-png']);
    expect(HDR_FORMAT_WORDS['hdr-jpeg'].label).toBe('HDR JPEG (gain map)');
    expect(HDR_FORMAT_WORDS['hdr-png'].label).toBe('HDR PNG (16-bit, PQ)');
    for (const format of HDR_FORMATS) expect(HDR_FORMAT_WORDS[format].help).toMatch(/designed|made for/);
  });

  it('says why HDR is not offered on the 8-bit fallback', () => {
    expect(hdrUnavailableReason(false)).toBeNull();
    expect(hdrUnavailableReason(true)).toMatch(/floating point/);
  });

  it('keeps the location for HDR files, which carry EXIF', () => {
    const keep = { ...DEFAULT_EXPORT_SETTINGS, metadata: 'all' as const, removeLocation: false };
    expect(locationKept({ ...keep, format: 'hdr-jpeg' })).toBe(true);
  });
});

describe('the size choices in the export form', () => {
  it('lets HDR files be made smaller, never larger, and keeps TIFF at full size', () => {
    expect(sizeChoicesFor('hdr-png', 'original')).toEqual({ canChoose: true, offersEnlarge: false, note: null });
    expect(sizeChoicesFor('hdr-jpeg', 'long')).toEqual({
      canChoose: true,
      offersEnlarge: false,
      note: 'HDR files are never enlarged: a photo smaller than this stays as it is.',
    });
    expect(sizeChoicesFor('jpeg', 'long')).toEqual({ canChoose: true, offersEnlarge: true, note: null });
    expect(sizeChoicesFor('jpeg', 'original')).toEqual({ canChoose: true, offersEnlarge: false, note: null });
    expect(sizeChoicesFor('tiff', 'long').canChoose).toBe(false);
  });

  it('keeps an HDR format at the size asked for, without enlarging', () => {
    const extras = { ...EXTRAS, size: { mode: 'long' as const, px: 2000 }, allowEnlarge: true };
    const png = fitExportChoices({ ...DEFAULT_EXPORT_SETTINGS, format: 'hdr-png', ...extras });
    expect(png).toMatchObject({ size: { mode: 'long', px: 2000 }, allowEnlarge: false });
    expect(png).toMatchObject({ colorSpace: 'rec2020', size: { mode: 'long', px: 2000 }, allowEnlarge: false });
    const jpeg = fitExportChoices({ ...DEFAULT_EXPORT_SETTINGS, format: 'hdr-jpeg', ...{ ...extras, size: { mode: 'megapixels', mp: 12 } } });
    expect(jpeg).toMatchObject({ size: { mode: 'megapixels', mp: 12 }, allowEnlarge: false });
    expect(jpeg).toMatchObject({ size: { mode: 'megapixels', mp: 12 }, allowEnlarge: false });
    const tiff = fitExportChoices({ ...DEFAULT_EXPORT_SETTINGS, format: 'tiff', ...extras });
    expect(tiff).toMatchObject({ size: { mode: 'original' }, allowEnlarge: false });
    expect(fitExportChoices({ ...DEFAULT_EXPORT_SETTINGS, format: 'jpeg', ...extras }).allowEnlarge).toBe(true);
  });
});

describe('deviceSizeNote', () => {
  const q2 = { width: 8368, height: 5584 };
  const small = { width: 6000, height: 4000 };

  it('names the largest size this device can export of one photo larger than its textures', () => {
    expect(deviceSizeNote([q2], 8192, { format: 'jpeg', ...EXTRAS })).toBe(
      'This photo is 8368 × 5584 pixels, more than this device’s graphics can edit (8190 on a side). ' +
        'The largest this device can export of it is 8190 × 5465, a crop smaller in proportion.',
    );
    expect(deviceSizeNote([q2], 8192, { format: 'tiff', ...{ ...EXTRAS, size: { mode: 'long', px: 2048 } } })).toContain('8190 × 5465');
  });

  it('says nothing when the photos fit, the size asked for fits, or the limit is unknown', () => {
    expect(deviceSizeNote([small], 8192, { format: 'jpeg', ...EXTRAS })).toBeNull();
    expect(deviceSizeNote([q2], 16384, { format: 'png', ...EXTRAS })).toBeNull();
    expect(deviceSizeNote([q2], 8192, { format: 'jpeg', ...{ ...EXTRAS, size: { mode: 'long', px: 4096 } } })).toBeNull();
    expect(deviceSizeNote([q2], null, { format: 'jpeg', ...EXTRAS })).toBeNull();
    expect(deviceSizeNote([null], 8192, { format: 'jpeg', ...EXTRAS })).toBeNull();
  });

  it('says a photo larger than the textures is exported a part at a time where the engine makes tiles', () => {
    expect(deviceSizeNote([q2], 8192, { format: 'jpeg', ...EXTRAS }, true)).toBe(
      'This photo is 8368 × 5584 pixels, more than this device’s graphics can edit at once (8190 on a side). It is exported at its full size, a part at a time.',
    );
    expect(deviceSizeNote([q2], 8192, { format: 'png', ...{ ...EXTRAS, size: { mode: 'long', px: 8300 } } }, true)).toBe(
      'This photo is 8368 × 5584 pixels, more than this device’s graphics can edit at once (8190 on a side). It is exported a part at a time.',
    );
    expect(deviceSizeNote([q2], 8192, { format: 'tiff', ...EXTRAS }, true)).toContain('at its full size, a part at a time');
    expect(deviceSizeNote([q2], 8192, { format: 'hdr-png', ...EXTRAS }, true)).toContain('at its full size, a part at a time');
    expect(deviceSizeNote([q2], 8192, { format: 'hdr-jpeg', ...{ ...EXTRAS, size: { mode: 'long', px: 8300 } } }, true)).toContain(
      'An HDR file is made a part at a time only at its full size; smaller, the largest this device can make is 8190 × 5465.',
    );
    expect(deviceSizeNote([q2, { width: 9000, height: 6000 }], 8192, { format: 'jpeg', ...EXTRAS }, true)).toBe(
      '2 of these photos are more than this device’s graphics can edit at once (8190 pixels on a side), so each is exported a part at a time.',
    );
    expect(deviceSizeNote([q2], 8192, { format: 'jpeg', ...{ ...EXTRAS, size: { mode: 'long', px: 4096 } } }, true)).toBeNull();
  });

  it('counts the photos it affects among several, and says an enlargement is made from the largest size', () => {
    const note = deviceSizeNote([q2, small, { width: 9000, height: 6000 }], 8192, { format: 'png', ...{ ...EXTRAS, size: { mode: 'long', px: 9000 }, allowEnlarge: true } });
    expect(note).toBe(
      '2 of these photos are more than this device’s graphics can edit (8190 pixels on a side), so each is exported at most 8190 pixels on its long edge, ' +
        'a crop smaller in proportion. Larger sizes are enlarged from that.',
    );
  });
});

describe('a border and a fixed size in the dialog', () => {
  const border = { size: 4, unit: 'percent' as const, color: '#ffffff', outerRadius: 0, innerRadius: 0, filmEdge: false };
  const canvas = { width: 1080, height: 1350 };
  const extras = { size: { mode: 'original' as const }, allowEnlarge: false, pngDepth: 16 as const, zip: true };

  it('the Size field shows a fixed size when the frame has one', () => {
    expect(sizeModeOf({ ...{}, ...extras })).toBe('original');
    expect(sizeModeOf({ ...{ frame: { canvas, background: '#ffffff', border: null } }, ...extras })).toBe('fixed');
    expect(sizeModeOf({ ...{ frame: { canvas: null, background: '#ffffff', border } }, ...{ size: { mode: 'long', px: 2048 } } })).toBe('long');
  });

  it('a TIFF keeps its border and drops a fixed size; a frame that draws nothing goes', () => {
    const framed = { ...DEFAULT_EXPORT_SETTINGS, format: 'tiff' as const, frame: { canvas, background: '#ffffff', border } };
    expect(fitExportChoices({ ...framed, ...extras }).frame).toEqual({ canvas: null, background: '#ffffff', border });
    const fixedOnly = { ...framed, frame: { canvas, background: '#ffffff', border: null } };
    expect('frame' in fitExportChoices({ ...fixedOnly, ...extras })).toBe(false);
    const jpeg = { ...framed, format: 'jpeg' as const };
    expect(fitExportChoices({ ...jpeg, ...extras }).frame).toEqual(jpeg.frame);
    const empty = { ...DEFAULT_EXPORT_SETTINGS, frame: { canvas: null, background: '#000000', border: null } };
    expect('frame' in fitExportChoices({ ...empty, ...extras })).toBe(false);
  });

  it('says a PNG at another size than the original is 8-bit', () => {
    expect(sizeChoicesFor('png', 'original', 16).note).toBeNull();
    expect(sizeChoicesFor('png', 'fixed', 16).note).toMatch(/written in 8 bits/);
    expect(sizeChoicesFor('png', 'long', 16).note).toMatch(/written in 8 bits/);
    expect(sizeChoicesFor('png', 'fixed', 8).note).toBeNull();
    expect(sizeChoicesFor('jpeg', 'fixed', 16)).toEqual({ canChoose: true, offersEnlarge: true, note: null });
    expect(sizeChoicesFor('hdr-jpeg', 'fixed').note).toMatch(/never enlarged/);
  });

  it('says a framed photo larger than the GPU is made from the largest size it can edit', () => {
    const big = { width: 12000, height: 8000 };
    const small = { width: 3000, height: 2000 };
    const bordered = { canvas: null, background: '#ffffff', border };
    // No frame, no photo over the limit, or a limit unknown: nothing to say.
    expect(framedDeviceNote([big], 8192, { format: 'jpeg', ...extras })).toBeNull();
    expect(framedDeviceNote([small], 8192, { format: 'jpeg', ...extras, frame: bordered })).toBeNull();
    expect(framedDeviceNote([big], null, { format: 'jpeg', ...extras, frame: bordered })).toBeNull();
    const one = framedDeviceNote([big], 8192, { format: 'jpeg', ...extras, frame: bordered });
    expect(one).toMatch(/12000 × 8000/);
    expect(one).toMatch(/not a part at a time/);
    // A fixed size holds the photo far smaller than the held image: nothing is lost.
    expect(framedDeviceNote([big], 8192, { format: 'jpeg', ...extras, frame: { canvas, background: '#ffffff', border } })).toBeNull();
    // So does a small size asked for.
    expect(framedDeviceNote([big], 8192, { format: 'jpeg', ...{ size: { mode: 'long', px: 2048 }, allowEnlarge: false }, frame: bordered })).toBeNull();
    expect(framedDeviceNote([big, small, big], 8192, { format: 'jpeg', ...extras, frame: bordered })).toMatch(/^2 of these photos are/);
    // A TIFF is always the full size, whatever the size setting says.
    expect(framedDeviceNote([big], 8192, { format: 'tiff', ...{ size: { mode: 'long', px: 2048 }, allowEnlarge: false }, frame: bordered })).not.toBeNull();
  });

  it('estimates an export’s size well enough to tell small from large', () => {
    const photo = { width: 6000, height: 4000 };
    const jpeg = estimateExportBytes([photo], { ...DEFAULT_EXPORT_SETTINGS, ...extras });
    expect(jpeg).toBeGreaterThan(5e6);
    expect(jpeg).toBeLessThan(30e6);
    expect(estimateExportBytes([photo, photo], { ...DEFAULT_EXPORT_SETTINGS, ...extras })).toBe(2 * jpeg);
    expect(estimateExportBytes([null], { ...DEFAULT_EXPORT_SETTINGS, ...extras })).toBe(jpeg);
    const tiff = estimateExportBytes([photo], { ...DEFAULT_EXPORT_SETTINGS, format: 'tiff', ...{ ...extras, size: { mode: 'long', px: 100 } } });
    expect(tiff).toBeGreaterThan(100e6);
    const fixed = estimateExportBytes([photo], { ...{ ...DEFAULT_EXPORT_SETTINGS, frame: { canvas, background: '#ffffff', border: null } }, ...extras });
    expect(fixed).toBeLessThan(2e6);
    // A 16-bit PNG at a fixed size is written in 8 bits.
    const png = { ...DEFAULT_EXPORT_SETTINGS, format: 'png' as const };
    const png16 = estimateExportBytes([photo], { ...png, ...extras });
    const pngFixed = estimateExportBytes([photo], { ...{ ...png, frame: { canvas, background: '#ffffff', border: null } }, ...extras });
    expect(pngFixed).toBe(Math.round(1080 * 1350 * 2.5));
    expect(png16).toBe(Math.round(24e6 * 5.5));
  });
});

describe('Rec. 2020 and a PNG that is not at its original size', () => {
  const extras = { size: { mode: 'original' as const }, allowEnlarge: false, pngDepth: 16 as const, zip: true };
  const png = { ...DEFAULT_EXPORT_SETTINGS, format: 'png' as const, colorSpace: 'rec2020' as const };
  it('is offered only where the PNG is 16-bit in fact', () => {
    expect(offeredColorSpaces('png', 16, true)).toContain('rec2020');
    expect(offeredColorSpaces('png', 16, false)).toEqual(['srgb', 'display-p3', 'adobe-rgb']);
    expect(offeredColorSpaces('tiff', 16, false)).toContain('rec2020');
    expect(isOriginalSize({ ...png, ...extras })).toBe(true);
    expect(isOriginalSize({ ...png, ...{ ...extras, size: { mode: 'long', px: 2048 } } })).toBe(false);
    expect(isOriginalSize({ ...{ frame: { canvas: { width: 1080, height: 1080 }, background: '#ffffff', border: null } }, ...extras })).toBe(false);
  });

  it('falls back to a space the file can hold when the size changes', () => {
    expect(fitExportChoices({ ...png, ...extras }).colorSpace).toBe('rec2020');
    expect(fitExportChoices({ ...png, ...{ ...extras, size: { mode: 'long', px: 2048 } } }).colorSpace).toBe('srgb');
    const fixed = { ...png, frame: { canvas: { width: 1080, height: 1080 }, background: '#ffffff', border: null } };
    expect(fitExportChoices({ ...fixed, ...extras }).colorSpace).toBe('srgb');
  });
});

describe('where a problem is said', () => {
  const border = { size: 4, unit: 'percent' as const, color: '#ffffff', outerRadius: 0, innerRadius: 0, filmEdge: false };
  it('is the group whose controls fix it', () => {
    const tooSmall = { ...DEFAULT_EXPORT_SETTINGS, frame: { canvas: { width: 4, height: 1080 }, background: '#ffffff', border } };
    expect(problemGroup(tooSmall)).toBe('size');
    const noRoom = { ...DEFAULT_EXPORT_SETTINGS, frame: { canvas: { width: 200, height: 1080 }, background: '#ffffff', border: { ...border, unit: 'px' as const, size: 100 } } };
    expect(problemGroup(noRoom)).toBe('border');
    const tooWide = { ...DEFAULT_EXPORT_SETTINGS, frame: { canvas: null, background: '#ffffff', border: { ...border, size: 80 } } };
    expect(problemGroup(tooWide)).toBe('border');
    const rec2020 = { ...DEFAULT_EXPORT_SETTINGS, format: 'png' as const, colorSpace: 'rec2020' as const, frame: { canvas: { width: 1080, height: 1080 }, background: '#ffffff', border: null } };
    expect(problemGroup(rec2020)).toBe('file');
  });
});

describe('the sizes the exports will be', () => {
  const extras = { size: { mode: 'original' as const }, allowEnlarge: false, pngDepth: 16 as const, zip: true };
  const photos = [{ width: 6000, height: 4000 }, { width: 4000, height: 6000 }, null, { width: 6000, height: 4000 }];

  it('are each photo’s own, sized, or its frame’s', () => {
    expect(exportFileSizes(photos, { ...DEFAULT_EXPORT_SETTINGS, ...extras })).toEqual([{ width: 6000, height: 4000 }, { width: 4000, height: 6000 }, null, { width: 6000, height: 4000 }]);
    expect(exportFileSizes(photos, { ...DEFAULT_EXPORT_SETTINGS, ...{ ...extras, size: { mode: 'long', px: 3000 } } })[1]).toEqual({ width: 2000, height: 3000 });
    const fixed = { ...DEFAULT_EXPORT_SETTINGS, frame: { canvas: { width: 1080, height: 1350 }, background: '#ffffff', border: null } };
    expect(exportFileSizes(photos, { ...fixed, ...extras })).toEqual([{ width: 1080, height: 1350 }, { width: 1080, height: 1350 }, null, { width: 1080, height: 1350 }]);
    const bordered = { ...DEFAULT_EXPORT_SETTINGS, frame: { canvas: null, background: '#ffffff', border: { size: 100, unit: 'px' as const, color: '#ffffff', outerRadius: 0, innerRadius: 0, filmEdge: false } } };
    expect(exportFileSizes(photos, { ...bordered, ...extras })[0]).toEqual({ width: 6200, height: 4200 });
    // A TIFF is the full size whatever the size setting says.
    expect(exportFileSizes(photos, { ...DEFAULT_EXPORT_SETTINGS, format: 'tiff', ...{ ...extras, size: { mode: 'long', px: 100 } } })[0]).toEqual({ width: 6000, height: 4000 });
  });

  it('are said once each, in order, with a bar between', () => {
    expect(sizesLine([])).toBe('');
    expect(sizesLine([null])).toBe('');
    expect(sizesLine([{ width: 1080, height: 1350 }, { width: 1080, height: 1350 }])).toBe('1080 × 1350');
    expect(sizesLine(exportFileSizes(photos, { ...DEFAULT_EXPORT_SETTINGS, ...extras }))).toBe('6000 × 4000 | 4000 × 6000');
    const many = [1, 2, 3, 4, 5].map((n) => ({ width: n * 100, height: 50 }));
    expect(sizesLine(many)).toBe('100 × 50 | 200 × 50 | 300 × 50 | 2 more');
  });
});

describe('what failed in an export', () => {
  const names: Record<string, string> = { v1: 'a.jpg', v2: 'b.jpg', v3: 'c.jpg', v4: 'd.jpg', v5: 'e.jpg' };
  const nameOf = (id: VersionId) => names[id] ?? null;

  it('names the photos each reason stopped, and counts past three', () => {
    const failures = ['v1', 'v2', 'v3', 'v4', 'v5'].map((versionId) => ({ versionId: readId<VersionId>(versionId), error: 'No room left in Google Drive' }));
    expect(failureLines([...failures, { versionId: readId('gone'), error: 'Photo not in the library' }], nameOf)).toEqual([
      'a.jpg, b.jpg, c.jpg and 2 more: No room left in Google Drive',
      'A photo no longer in the library: Photo not in the library',
    ]);
  });

  it('lists three reasons at most', () => {
    const failures = ['v1', 'v2', 'v3', 'v4'].map((versionId, i) => ({ versionId: readId<VersionId>(versionId), error: `reason ${i}` }));
    expect(failureLines(failures, nameOf)).toEqual(['a.jpg: reason 0', 'b.jpg: reason 1', 'c.jpg: reason 2']);
  });
});

describe('output sharpening in the export form', () => {
  it('starts a kind at Standard from Off, keeps the amount between kinds, and is off for Off', () => {
    expect(Object.values(SHARPEN_FOR_WORDS)).toEqual(['Screen', 'Matte paper', 'Glossy paper']);
    expect(sharpenFor(undefined, 'matte')).toEqual({ for: 'matte', amount: 'standard' });
    expect(sharpenFor({ for: 'matte', amount: 'high' }, 'glossy')).toEqual({ for: 'glossy', amount: 'high' });
    expect(sharpenFor({ for: 'screen', amount: 'low' }, 'off')).toBeUndefined();
  });
});

describe('the watermark in the export form', () => {
  const typed = { ...DEFAULT_WATERMARK, enabled: true, text: '© Ada', size: 8, place: 'top' as const };

  it('names the nine places row by row', () => {
    expect(WATERMARK_PLACES.map((place) => WATERMARK_PLACE_WORDS[place])).toEqual([
      'Top left',
      'Top',
      'Top right',
      'Left',
      'Centre',
      'Right',
      'Bottom left',
      'Bottom',
      'Bottom right',
    ]);
  });

  it('says to type the text only when the box is ticked and nothing is typed', () => {
    expect(watermarkNote(undefined)).toBeNull();
    expect(watermarkNote(DEFAULT_WATERMARK)).toBeNull();
    expect(watermarkNote({ ...DEFAULT_WATERMARK, enabled: true })).toBe('Type the text to add.');
    expect(watermarkNote({ ...DEFAULT_WATERMARK, enabled: true, text: '   ' })).toBe('Type the text to add.');
    expect(watermarkNote(typed)).toBeNull();
  });

  it('keeps the text for the defaults, turned off, with the other choices reset', () => {
    expect(keptWatermark(typed)).toEqual({ ...DEFAULT_WATERMARK, text: '© Ada' });
    expect(keptWatermark({ ...DEFAULT_WATERMARK, enabled: true })).toBeUndefined();
    expect(keptWatermark(undefined)).toBeUndefined();
  });

  it('compares its choices without the text', () => {
    expect(watermarkChoicesKey(undefined)).toBeNull();
    expect(watermarkChoicesKey({ ...DEFAULT_WATERMARK, text: 'kept' })).toBeNull();
    expect(watermarkChoicesKey(typed)).not.toBeNull();
    expect(watermarkChoicesKey(typed)).toBe(watermarkChoicesKey({ ...typed, text: 'other' }));
    expect(watermarkChoicesKey({ ...DEFAULT_WATERMARK, margin: 5 })).not.toBeNull();
  });

  it('puts a watermark that cannot be used in the Watermark tab, and only when it is the problem said', () => {
    const tooLong = { ...DEFAULT_EXPORT_SETTINGS, watermark: { ...typed, text: 'x'.repeat(201) } };
    expect(problemGroup(tooLong)).toBe('watermark');
    const tooLarge = { ...DEFAULT_EXPORT_SETTINGS, watermark: { ...typed, size: 40 } };
    expect(problemGroup(tooLarge)).toBe('watermark');
    // Off, or with no text, it adds nothing and stops nothing.
    expect(problemGroup({ ...DEFAULT_EXPORT_SETTINGS, watermark: { ...typed, enabled: false, size: 40 } })).toBe('file');
    // A colour space the file cannot hold is said first, in File.
    const both = { ...tooLarge, format: 'jpeg' as const, colorSpace: 'rec2020' as const };
    expect(problemGroup(both)).toBe('file');
  });
});

describe('the preview’s gamut warning', () => {
  it('marks the colours outside the space chosen, and none for Rec. 2020', () => {
    expect(gamutWarningTarget({ format: 'jpeg' })).toBe('srgb');
    expect(gamutWarningTarget({ format: 'png', colorSpace: 'display-p3' })).toBe('display-p3');
    expect(gamutWarningTarget({ format: 'tiff', colorSpace: 'rec2020' })).toBeNull();
    expect(gamutWarningTarget({ format: 'hdr-png', colorSpace: 'rec2020' })).toBeNull();
    expect(gamutWarningTarget({ format: 'hdr-jpeg', colorSpace: 'srgb' })).toBe('srgb');
    expect(gamutWarningTarget({ format: 'jpeg', colorSpace: 'adobe-rgb' })).toBe('adobe-rgb');
    expect(gamutWarningTarget({ format: 'tiff', colorSpace: 'prophoto' })).toBeNull();
  });

  it('is named for that space', () => {
    expect(gamutWarningLabel({ format: 'jpeg', colorSpace: 'srgb' })).toBe('Show colours outside sRGB');
    expect(gamutWarningLabel({ format: 'jpeg', colorSpace: 'display-p3' })).toBe('Show colours outside Display P3');
    expect(gamutWarningLabel({ format: 'png', colorSpace: 'rec2020' })).toBe('Show colours outside Rec. 2020');
    expect(gamutWarningLabel({ format: 'hdr-png' })).toBe('Show colours outside Rec. 2020');
    expect(gamutWarningWords('srgb')).toBe('Colours outside sRGB are shown in grey.');
    expect(gamutWarningLabel({ format: 'jpeg', colorSpace: 'adobe-rgb' })).toBe('Show colours outside Adobe RGB (1998) compatible');
    expect(gamutWarningWords('adobe-rgb')).toBe('Colours outside Adobe RGB (1998) compatible are shown in grey.');
  });

  it('says why it cannot be shown for Rec. 2020 and on the 8-bit fallback', () => {
    expect(gamutWarningUnavailable({ format: 'jpeg', colorSpace: 'display-p3' }, false)).toBeNull();
    expect(gamutWarningUnavailable({ format: 'png', colorSpace: 'rec2020' }, false)).toBe('Rec. 2020 holds every colour the editor works in.');
    expect(gamutWarningUnavailable({ format: 'hdr-png' }, false)).toBe('Rec. 2020 holds every colour the editor works in.');
    expect(gamutWarningUnavailable({ format: 'tiff', colorSpace: 'prophoto' }, false)).toBe('ProPhoto (ROMM RGB) holds every colour the editor works in.');
    expect(gamutWarningUnavailable({ format: 'jpeg', colorSpace: 'adobe-rgb' }, false)).toBeNull();
    expect(gamutWarningUnavailable({ format: 'jpeg' }, true)).toMatch(/^Not available: this GPU cannot render in floating point/);
  });
});

describe('the preview’s size', () => {
  it('asks for the fixed size in Fit, and for the stage in device pixels at 100 %, never more than the fixed size', () => {
    expect(previewLongEdge('fit', 400, 1200)).toBe(1200);
    expect(previewLongEdge('actual', null, 1200)).toBe(1200);
    expect(previewLongEdge('actual', 0, 1200)).toBe(1200);
    expect(previewLongEdge('actual', 801, 1200)).toBe(816);
    expect(previewLongEdge('actual', 800, 1200)).toBe(800);
    expect(previewLongEdge('actual', 2400, 1200)).toBe(1200);
  });
});
