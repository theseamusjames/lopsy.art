import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EXPORT_SETTINGS,
  canEnlarge,
  COLOR_SPACE_NAMES,
  colorSpaceProblem,
  colorSpacesFor,
  containerOf,
  exportSettingsFromJson,
  exportSettingsProblem,
  isAlwaysFullSize,
  isHdrFormat,
  isSixteenBit,
  mimeTypeFor,
  needsSixteenBits,
  usesQuality,
} from './settings';
import { WEBP_MAX_SIDE } from './webp';

describe('export colour spaces', () => {
  it('offers Rec. 2020 and ProPhoto for 16-bit files only: TIFF, and PNG at 16 bits', () => {
    expect(colorSpacesFor('tiff')).toEqual(['srgb', 'display-p3', 'adobe-rgb', 'rec2020', 'prophoto']);
    expect(colorSpacesFor('png')).toEqual(['srgb', 'display-p3', 'adobe-rgb', 'rec2020', 'prophoto']);
    expect(colorSpacesFor('png', 8)).toEqual(['srgb', 'display-p3', 'adobe-rgb']);
    expect(colorSpacesFor('jpeg')).toEqual(['srgb', 'display-p3', 'adobe-rgb']);
    expect(needsSixteenBits('prophoto') && needsSixteenBits('rec2020')).toBe(true);
    expect(needsSixteenBits('adobe-rgb') || needsSixteenBits('display-p3') || needsSixteenBits('srgb')).toBe(false);
  });

  it('offers Adobe RGB (1998) compatible for print files, in 8 or 16 bits, but not WebP', () => {
    for (const settings of [
      { format: 'jpeg' as const },
      { format: 'png' as const, pngDepth: 8 as const },
      { format: 'png' as const, pngDepth: 16 as const },
      { format: 'tiff' as const },
    ]) {
      expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, ...settings, colorSpace: 'adobe-rgb' })).toBeNull();
    }
    // A resized 16-bit PNG is an 8-bit one, which Adobe RGB is fine in.
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, format: 'png', colorSpace: 'adobe-rgb', size: { mode: 'long', px: 2048 } })).toBeNull();
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, format: 'webp', colorSpace: 'adobe-rgb' })).toBe(
      'A WebP is for screens. For Adobe RGB (1998) compatible, choose JPEG, PNG or TIFF.',
    );
    expect(colorSpaceProblem('webp', 'adobe-rgb')).toMatch(/JPEG, PNG or TIFF/);
    expect(colorSpaceProblem('jpeg', 'adobe-rgb')).toBeNull();
  });

  it('names the print spaces without either trade name alone', () => {
    expect(COLOR_SPACE_NAMES['adobe-rgb']).toBe('Adobe RGB (1998) compatible');
    expect(COLOR_SPACE_NAMES.prophoto).toBe('ProPhoto (ROMM RGB)');
  });

  it('says why an 8-bit file cannot be ProPhoto, and makes a ProPhoto PNG at the original size only', () => {
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, format: 'jpeg', colorSpace: 'prophoto' })).toBe(
      'ProPhoto (ROMM RGB) needs a 16-bit file (TIFF, or a 16-bit PNG): in 8 bits it bands.',
    );
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, format: 'png', pngDepth: 8, colorSpace: 'prophoto' })).toMatch(/16-bit/);
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, format: 'webp', colorSpace: 'prophoto' })).toMatch(/16-bit/);
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, format: 'tiff', colorSpace: 'prophoto' })).toBeNull();
    const png = { ...DEFAULT_EXPORT_SETTINGS, format: 'png' as const, pngDepth: 16 as const, colorSpace: 'prophoto' as const };
    expect(exportSettingsProblem({ ...png, size: { mode: 'original' } })).toBeNull();
    expect(exportSettingsProblem({ ...png, size: { mode: 'long', px: 2048 } })).toBe(
      'A ProPhoto (ROMM RGB) PNG is made at the original size. Choose Original size, or TIFF.',
    );
    const frame = { canvas: { width: 3000, height: 2000 }, background: '#ffffff', border: null };
    expect(exportSettingsProblem({ ...png, frame })).toMatch(/ProPhoto \(ROMM RGB\) PNG is made at the original size/);
  });

  it('keeps a stored print space only where the file can carry it', () => {
    expect(exportSettingsFromJson({ format: 'tiff', colorSpace: 'prophoto' }).colorSpace).toBe('prophoto');
    expect(exportSettingsFromJson({ format: 'png', colorSpace: 'prophoto' }).colorSpace).toBe('prophoto');
    expect(exportSettingsFromJson({ format: 'png', pngDepth: 8, colorSpace: 'prophoto' }).colorSpace).toBe('srgb');
    expect(exportSettingsFromJson({ format: 'jpeg', colorSpace: 'prophoto' }).colorSpace).toBe('srgb');
    expect(exportSettingsFromJson({ format: 'jpeg', colorSpace: 'adobe-rgb' }).colorSpace).toBe('adobe-rgb');
    expect(exportSettingsFromJson({ format: 'png', pngDepth: 8, colorSpace: 'adobe-rgb' }).colorSpace).toBe('adobe-rgb');
    expect(exportSettingsFromJson({ format: 'webp', colorSpace: 'adobe-rgb' }).colorSpace).toBe('srgb');
    expect(exportSettingsFromJson({ format: 'jpeg', colorSpace: 'adobe' }).colorSpace).toBe('srgb');
  });

  it('says why an 8-bit file cannot be Rec. 2020', () => {
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, format: 'jpeg', colorSpace: 'rec2020' })).toMatch(/16-bit/);
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, format: 'png', pngDepth: 8, colorSpace: 'rec2020' })).toMatch(/16-bit/);
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, format: 'tiff', colorSpace: 'rec2020' })).toBeNull();
    expect(exportSettingsProblem({ ...DEFAULT_EXPORT_SETTINGS, format: 'png', pngDepth: 16, colorSpace: 'rec2020', size: { mode: 'original' } })).toBeNull();
  });

  it('makes a Rec. 2020 PNG at the original size only', () => {
    const png = { ...DEFAULT_EXPORT_SETTINGS, format: 'png' as const, pngDepth: 16 as const, colorSpace: 'rec2020' as const };
    expect(exportSettingsProblem({ ...png, size: { mode: 'long', px: 2048 } })).toMatch(/original size/);
    expect(exportSettingsProblem({ ...png, size: { mode: 'megapixels', mp: 12 } })).toMatch(/original size/);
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
    expect(exportSettingsProblem({ ...base, size: { mode: 'long', px: 2048 } })).toBeNull();
    expect(exportSettingsProblem({ ...base, size: { mode: 'short', px: 1080 } })).toBeNull();
    expect(exportSettingsProblem({ ...base, format: 'hdr-jpeg', colorSpace: 'srgb', size: { mode: 'megapixels', mp: 12 } })).toBeNull();
    expect(exportSettingsProblem({ ...base, size: { mode: 'long', px: 2048 }, allowEnlarge: true })).toBe('HDR files are never made larger than the photo.');
    expect(exportSettingsProblem({ ...base, colorSpace: 'srgb' })).toBe('An HDR PNG is always Rec. 2020.');
    expect(exportSettingsProblem({ ...base, format: 'hdr-jpeg', colorSpace: 'display-p3' })).toBe('An HDR JPEG’s picture is always sRGB.');
  });

  it('reads a stored HDR preset back at its size, never enlarged, in its own space', () => {
    const png = exportSettingsFromJson({ format: 'hdr-png', colorSpace: 'srgb', size: { mode: 'long', px: 2048 }, allowEnlarge: true });
    expect(png).toMatchObject({ format: 'hdr-png', colorSpace: 'rec2020', size: { mode: 'long', px: 2048 }, allowEnlarge: false });
    expect(exportSettingsProblem(png)).toBeNull();
    expect(exportSettingsFromJson({ format: 'hdr-jpeg' })).toMatchObject({ format: 'hdr-jpeg', colorSpace: 'srgb' });
  });

  it('reads back only settings it would export', () => {
    // Each value reads well; together a ProPhoto PNG resized contradicts, so the size gives way.
    const png = exportSettingsFromJson({ format: 'png', colorSpace: 'prophoto', size: { mode: 'long', px: 2048 } });
    expect(png).toMatchObject({ format: 'png', colorSpace: 'prophoto', size: { mode: 'original' } });
    // A size past the export limits is not a size: the default.
    expect(exportSettingsFromJson({ format: 'jpeg', size: { mode: 'long', px: 100_000 } }).size).toEqual({ mode: 'original' });
    // The field the size replaced means nothing now.
    expect(exportSettingsFromJson({ format: 'jpeg', maxLongEdge: 2048 })).not.toHaveProperty('maxLongEdge');
    for (const stored of [
      { format: 'png', colorSpace: 'rec2020', pngDepth: 16, size: { mode: 'megapixels', mp: 12 }, allowEnlarge: true },
      { format: 'png', colorSpace: 'prophoto', frame: { canvas: { width: 3000, height: 2000 }, background: '#ffffff', border: null } },
      { format: 'hdr-png', colorSpace: 'srgb', allowEnlarge: true },
      { format: 'nonsense', quality: 7, size: 'big' },
    ]) {
      expect(exportSettingsProblem(exportSettingsFromJson(stored)), JSON.stringify(stored)).toBeNull();
    }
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
