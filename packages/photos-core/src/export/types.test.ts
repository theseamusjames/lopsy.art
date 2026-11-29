import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EXPORT_SETTINGS,
  canEnlarge,
  colorSpacesFor,
  containerOf,
  exportSettingsFromJson,
  exportSettingsProblem,
  isAlwaysFullSize,
  isHdrFormat,
  isSixteenBit,
  mimeTypeFor,
  usesQuality,
} from './types';
import { WEBP_MAX_SIDE } from './webp';

describe('export colour spaces', () => {
  it('offers Rec. 2020 for 16-bit files only: TIFF, and PNG at 16 bits', () => {
    expect(colorSpacesFor('tiff')).toEqual(['srgb', 'display-p3', 'rec2020']);
    expect(colorSpacesFor('png')).toEqual(['srgb', 'display-p3', 'rec2020']);
    expect(colorSpacesFor('png', 8)).toEqual(['srgb', 'display-p3']);
    expect(colorSpacesFor('jpeg')).toEqual(['srgb', 'display-p3']);
  });

  it('says why an 8-bit file cannot be Rec. 2020', () => {
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, format: 'jpeg', colorSpace: 'rec2020' })).toMatch(/16-bit/);
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, format: 'png', pngDepth: 8, colorSpace: 'rec2020' })).toMatch(/16-bit/);
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, format: 'tiff', colorSpace: 'rec2020' })).toBeNull();
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, format: 'png', pngDepth: 16, colorSpace: 'rec2020', maxLongEdge: null, size: { mode: 'original' } })).toBeNull();
  });

  it('makes a Rec. 2020 PNG at the original size only', () => {
    const png = { ...DEFAULT_EXPORT_SETTINGS, format: 'png' as const, pngDepth: 16 as const, colorSpace: 'rec2020' as const };
    expect(exportSettingsProblem({ ...png, maxLongEdge: 2048, size: { mode: 'long', px: 2048 } })).toMatch(/original size/);
    expect(exportSettingsProblem({ ...png, maxLongEdge: null, size: { mode: 'megapixels', mp: 12 } })).toMatch(/original size/);
  });

  it('keeps a stored Rec. 2020 choice only where the file can carry it', () => {
    expect(exportSettingsFromJson({ format: 'png', colorSpace: 'rec2020' }).colorSpace).toBe('rec2020');
    expect(exportSettingsFromJson({ format: 'png', pngDepth: 8, colorSpace: 'rec2020' }).colorSpace).toBe('srgb');
    expect(exportSettingsFromJson({ format: 'jpeg', colorSpace: 'rec2020' }).colorSpace).toBe('srgb');
  });
});

describe('WebP', () => {
  it('is an 8-bit file with quality, in sRGB or Display P3, written as WebP', () => {
    expect(colorSpacesFor('webp')).toEqual(['srgb', 'display-p3']);
    expect(colorSpacesFor('webp', 16)).toEqual(['srgb', 'display-p3']);
    expect(mimeTypeFor('webp')).toBe('image/webp');
    expect(usesQuality('webp')).toBe(true);
    expect(containerOf('webp')).toBe('webp');
    expect(isSixteenBit('webp')).toBe(false);
    expect(isHdrFormat('webp')).toBe(false);
    expect(canEnlarge('webp')).toBe(true);
  });

  it('is read back from a stored preset, and refuses Rec. 2020', () => {
    expect(exportSettingsFromJson({ format: 'webp', colorSpace: 'display-p3', quality: 0.8 })).toMatchObject({ format: 'webp', colorSpace: 'display-p3', quality: 0.8 });
    expect(exportSettingsFromJson({ format: 'webp', colorSpace: 'rec2020' }).colorSpace).toBe('srgb');
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, format: 'webp', colorSpace: 'rec2020' })).toMatch(/16-bit/);
  });

  it('refuses a fixed size larger than a WebP can be, with a sentence', () => {
    const fixed = (width: number, height: number) => ({ canvas: { width, height }, background: '#ffffff', border: null });
    expect(WEBP_MAX_SIDE).toBe(16383);
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, format: 'webp', frame: fixed(16383, 6000) })).toBeNull();
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, format: 'webp', frame: fixed(16384, 1000) })).toBe(
      'A WebP is at most 16,383 pixels on each side. Choose a smaller size, or JPEG.',
    );
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, format: 'jpeg', frame: fixed(16384, 1000) })).toBeNull();
  });
});

describe('HDR export formats', () => {
  it('has one colour space each and no choice', () => {
    expect(colorSpacesFor('hdr-png')).toEqual(['rec2020']);
    expect(colorSpacesFor('hdr-jpeg')).toEqual(['srgb']);
  });

  it('names what each is and how it is written', () => {
    expect(isHdrFormat('hdr-png')).toBe(true);
    expect(isHdrFormat('hdr-jpeg')).toBe(true);
    expect(isHdrFormat('png')).toBe(false);
    expect(mimeTypeFor('hdr-png')).toBe('image/png');
    expect(mimeTypeFor('hdr-jpeg')).toBe('image/jpeg');
    expect(containerOf('hdr-png')).toBe('png');
    expect(containerOf('hdr-jpeg')).toBe('jpeg');
    expect(isSixteenBit('hdr-png')).toBe(true);
    expect(isAlwaysFullSize('hdr-jpeg')).toBe(false);
    expect(isAlwaysFullSize('hdr-png')).toBe(false);
    expect(isAlwaysFullSize('tiff')).toBe(true);
    expect(isAlwaysFullSize('jpeg')).toBe(false);
    expect(canEnlarge('hdr-jpeg')).toBe(false);
    expect(canEnlarge('hdr-png')).toBe(false);
    expect(canEnlarge('tiff')).toBe(false);
    expect(canEnlarge('jpeg')).toBe(true);
    expect(canEnlarge('png')).toBe(true);
    expect(usesQuality('hdr-jpeg')).toBe(true);
    expect(usesQuality('hdr-png')).toBe(false);
  });

  it('makes HDR files at a chosen size, never enlarged, in their own space', () => {
    const base = { ...DEFAULT_EXPORT_SETTINGS, format: 'hdr-png' as const, colorSpace: 'rec2020' as const };
    expect(exportSettingsProblem(base)).toBeNull();
    expect(exportSettingsProblem({ ...base, size: { mode: 'long', px: 2048 }, maxLongEdge: 2048 })).toBeNull();
    expect(exportSettingsProblem({ ...base, size: { mode: 'short', px: 1080 } })).toBeNull();
    expect(exportSettingsProblem({ ...base, format: 'hdr-jpeg', colorSpace: 'srgb', size: { mode: 'megapixels', mp: 12 } })).toBeNull();
    expect(exportSettingsProblem({ ...base, size: { mode: 'long', px: 2048 }, allowEnlarge: true })).toBe('HDR files are never made larger than the photo.');
    expect(exportSettingsProblem({ ...base, colorSpace: 'srgb' })).toBe('An HDR PNG is always Rec. 2020.');
    expect(exportSettingsProblem({ ...base, format: 'hdr-jpeg', colorSpace: 'display-p3' })).toBe('An HDR JPEG’s picture is always sRGB.');
  });

  it('reads a stored HDR preset back at its size, never enlarged, in its own space', () => {
    const png = exportSettingsFromJson({ format: 'hdr-png', colorSpace: 'srgb', maxLongEdge: 2048, size: { mode: 'long', px: 2048 }, allowEnlarge: true });
    expect(png).toMatchObject({ format: 'hdr-png', colorSpace: 'rec2020', maxLongEdge: 2048, size: { mode: 'long', px: 2048 }, allowEnlarge: false });
    expect(exportSettingsProblem(png)).toBeNull();
    expect(exportSettingsFromJson({ format: 'hdr-jpeg' })).toMatchObject({ format: 'hdr-jpeg', colorSpace: 'srgb' });
  });
});

describe('an export’s frame in its settings', () => {
  const frame = {
    canvas: { width: 1080, height: 1350 },
    background: '#ffffff',
    border: { size: 4, unit: 'percent' as const, color: '#101010', outerRadius: 0, innerRadius: 1, filmEdge: false },
  };

  it('is read back from a stored preset, and absent when there is none', () => {
    expect(exportSettingsFromJson({ format: 'jpeg', frame })).toMatchObject({ frame });
    expect('frame' in exportSettingsFromJson({ format: 'jpeg' })).toBe(false);
    expect('frame' in exportSettingsFromJson({ format: 'jpeg', frame: { canvas: null, border: null } })).toBe(false);
  });

  it('a TIFF keeps its border and loses a fixed size', () => {
    expect(exportSettingsFromJson({ format: 'tiff', frame }).frame).toEqual({ ...frame, canvas: null });
    expect('frame' in exportSettingsFromJson({ format: 'tiff', frame: { ...frame, border: null } })).toBe(false);
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, format: 'tiff', frame })).toMatch(/TIFF is always the photo’s full size/);
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, format: 'tiff', frame: { ...frame, canvas: null } })).toBeNull();
  });

  it('says why a frame cannot be used', () => {
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, frame })).toBeNull();
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, format: 'hdr-jpeg', frame })).toBeNull();
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, frame: { ...frame, canvas: { width: 8, height: 8 } } })).toMatch(/fixed size/);
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, format: 'png', colorSpace: 'rec2020', frame })).toMatch(/Rec. 2020 PNG is made at the original size/);
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, format: 'png', colorSpace: 'rec2020', frame: { ...frame, canvas: null } })).toBeNull();
  });
});

describe('output sharpening and a watermark in the settings', () => {
  const watermark = { enabled: true, text: '© 2026', font: 'mono' as const, size: 4, opacity: 0.5, color: 'black' as const, place: 'top-left' as const, margin: 2 };

  it('are read back from a stored preset, and absent when there are none', () => {
    const read = exportSettingsFromJson(JSON.parse(JSON.stringify({ format: 'jpeg', sharpen: { for: 'glossy', amount: 'high' }, watermark })));
    expect(read.sharpen).toEqual({ for: 'glossy', amount: 'high' });
    expect(read.watermark).toEqual(watermark);
    const plain = exportSettingsFromJson({ format: 'jpeg' });
    expect('sharpen' in plain).toBe(false);
    expect('watermark' in plain).toBe(false);
  });

  it('drop what is not valid: sharpening off, the watermark’s fields their defaults', () => {
    const read = exportSettingsFromJson({ format: 'png', sharpen: { for: 'paper', amount: 'standard' }, watermark: { ...watermark, size: 50, place: 'middle' } });
    expect('sharpen' in read).toBe(false);
    expect(read.watermark).toEqual({ ...watermark, size: 3, place: 'bottom-right' });
    expect('watermark' in exportSettingsFromJson({ format: 'png', watermark: 'text' })).toBe(false);
  });

  it('say why a watermark cannot be used', () => {
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, watermark, sharpen: { for: 'screen', amount: 'low' } })).toBeNull();
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, watermark: { ...watermark, opacity: 0 } })).toMatch(/opacity/);
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, watermark: { ...watermark, enabled: false, opacity: 0 } })).toBeNull();
  });
});
