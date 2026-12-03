import { describe, expect, it } from 'vitest';
import { DEFAULT_RECIPE } from '@lopsy/photos-core/library/recipe';
import { formatOf, harnessAsset, harnessIsoFrom, harnessVersion } from './standalone-asset';
import { readId } from '@lopsy/photos-core/core/id';

describe('formatOf', () => {
  it('reads the extension first, then the type', () => {
    expect(formatOf('DSCF0001.RAF', '')).toBe('raf');
    expect(formatOf('DSC06677.ARW', '')).toBe('arw');
    expect(formatOf('blob', 'image/x-sony-arw')).toBe('arw');
    expect(formatOf('IMG_0001.CR2', '')).toBe('cr2');
    expect(formatOf('blob', 'image/x-canon-cr2')).toBe('cr2');
    expect(formatOf('DSC_0001.NEF', '')).toBe('nef');
    expect(formatOf('blob', 'image/x-nikon-nef')).toBe('nef');
    // Not formats the Edit view opens: a CR3 and a COOLPIX NRW are refused by the engine.
    expect(formatOf('IMG_0001.CR3', 'image/x-canon-cr3')).toBeNull();
    expect(formatOf('DSCN0001.NRW', '')).toBeNull();
    expect(formatOf('photo.JPG', 'image/jpeg')).toBe('jpeg');
    expect(formatOf('blob', 'image/webp')).toBe('webp');
    expect(formatOf('notes.txt', 'text/plain')).toBeNull();
    // A phone's photo: AVIF, HEIC (or HEIF, or a Canon .HIF) and JPEG XL, by name or by type.
    expect(formatOf('PXL_0001.avif', '')).toBe('avif');
    expect(formatOf('IMG_0001.HEIC', '')).toBe('heic');
    expect(formatOf('IMG_0001.HEIF', '')).toBe('heic');
    expect(formatOf('IMG_0001.HIF', '')).toBe('heic');
    expect(formatOf('blob', 'image/heif')).toBe('heic');
    expect(formatOf('photo.jxl', '')).toBe('jxl');
    expect(formatOf('blob', 'image/jxl')).toBe('jxl');
  });
});

describe('harness records', () => {
  it('links the version to the asset', () => {
    const asset = harnessAsset(readId('a1'), 'x.png', 10, 'png', 'image/png');
    const version = harnessVersion(asset);
    expect(version.id).toBe(asset.primaryVersionId);
    expect(version.assetId).toBe('a1');
    expect(version.recipe).toBe(DEFAULT_RECIPE);
  });
});

describe('harnessIsoFrom', () => {
  it('reads ?iso= in a development build only, as a positive number', () => {
    expect(harnessIsoFrom('?iso=3200', true)).toBe(3200);
    expect(harnessIsoFrom('?full-size-delay=never&iso=800', true)).toBe(800);
    expect(harnessIsoFrom('?iso=3200', false)).toBeNull();
    expect(harnessIsoFrom('', true)).toBeNull();
    expect(harnessIsoFrom('?iso=0', true)).toBeNull();
    expect(harnessIsoFrom('?iso=lots', true)).toBeNull();
  });

  it("gives the photo that ISO as its exposure", () => {
    expect(harnessAsset(readId('a'), 'x.dng', 1, 'dng', '', 6400).exposure?.iso).toBe(6400);
    expect(harnessAsset(readId('a'), 'x.dng', 1, 'dng', '').exposure).toBeNull();
  });
});
