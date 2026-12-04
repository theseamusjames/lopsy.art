import { describe, expect, it } from 'vitest';
import { DEFAULT_EXPORT_SETTINGS, exportSettingsFromJson } from '@lopsy/photos-core/export/settings';
import { allowsEnlarge, outputSize, pngDepthOf, sizingOf, zipsDownload } from './export-size';

const image = { width: 6000, height: 4000 };

describe('export size', () => {
  it('sizes by long edge, short edge and megapixels', () => {
    expect(outputSize(image, { size: { mode: 'original' }, allowEnlarge: false })).toBe(image);
    expect(outputSize(image, { size: { mode: 'long', px: 3000 }, allowEnlarge: false })).toEqual({ width: 3000, height: 2000 });
    expect(outputSize(image, { size: { mode: 'short', px: 1000 }, allowEnlarge: false })).toEqual({ width: 1500, height: 1000 });
    expect(outputSize(image, { size: { mode: 'megapixels', mp: 6 }, allowEnlarge: false })).toEqual({ width: 3000, height: 2000 });
  });

  it('enlarges only when allowed', () => {
    expect(outputSize(image, { size: { mode: 'long', px: 12000 }, allowEnlarge: false })).toBe(image);
    expect(outputSize(image, { size: { mode: 'long', px: 12000 }, allowEnlarge: true })).toEqual({ width: 12000, height: 8000 });
  });

  it('reads the optional fields with their defaults', () => {
    expect(allowsEnlarge(DEFAULT_EXPORT_SETTINGS)).toBe(false);
    expect(pngDepthOf(DEFAULT_EXPORT_SETTINGS)).toBe(16);
    expect(zipsDownload(DEFAULT_EXPORT_SETTINGS)).toBe(true);
    const set = { ...DEFAULT_EXPORT_SETTINGS, size: { mode: 'short' as const, px: 1080 }, allowEnlarge: true, pngDepth: 8 as const, zip: false };
    expect([allowsEnlarge(set), pngDepthOf(set), zipsDownload(set)]).toEqual([true, 8, false]);
    expect(sizingOf(set)).toEqual({ size: { mode: 'short', px: 1080 }, allowEnlarge: true });
  });

  it('are real settings fields that survive a saved preset', () => {
    const settings = { ...DEFAULT_EXPORT_SETTINGS, format: 'png' as const, size: { mode: 'megapixels' as const, mp: 12 }, allowEnlarge: true, pngDepth: 8 as const, zip: false };
    const saved = exportSettingsFromJson(JSON.parse(JSON.stringify(settings)));
    expect(saved).toMatchObject({ size: { mode: 'megapixels', mp: 12 }, allowEnlarge: true, pngDepth: 8, zip: false });
  });
});
