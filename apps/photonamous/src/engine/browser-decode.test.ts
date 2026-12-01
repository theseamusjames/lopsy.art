import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrowserCannotDecodeError } from '@lopsy/photos-core/import/browser-decode';
import { buildHeif, buildJpeg, heifProperty } from '@lopsy/photos-core/import/test-support/builders';
import { CAMERA_AVIF, P3_10BIT_AVIF } from '@lopsy/photos-core/import/test-support/modern-fixtures';
import { decodeBitmap, decodeColourOf, forgetUndecodable, hdrDecodeNote, isKnownUndecodable } from './browser-decode';

const blob = (bytes: Uint8Array, type = '') => new Blob([bytes.slice()], { type });

function avif(properties: Uint8Array[]): Uint8Array {
  return buildHeif({ major: 'avif', compatible: ['mif1'], primary: 1, items: [{ id: 1, type: 'av01', data: new Uint8Array(8), properties: [heifProperty.ispe(64, 48), ...properties] }] });
}

describe('how a photo is drawn for the engine', () => {
  it('keeps the plain canvas for an 8-bit sRGB AVIF, and for JPEG, PNG and WebP', async () => {
    expect(await decodeColourOf(blob(CAMERA_AVIF), 'avif')).toEqual({ wide: false, hdr: null });
    expect(await decodeColourOf(blob(buildJpeg({ width: 4, height: 3 })), 'jpeg')).toEqual({ wide: false, hdr: null });
  });

  it('draws a 10-bit Display P3 AVIF on the wide canvas', async () => {
    expect(await decodeColourOf(blob(P3_10BIT_AVIF), 'avif')).toEqual({ wide: true, hdr: null });
    expect(await decodeColourOf(blob(avif([heifProperty.nclx(9, 1, 9)])), 'avif')).toEqual({ wide: true, hdr: null });
  });

  it("notes an HDR AVIF's transfer, which the browser's 2D canvas renders as SDR", async () => {
    const pq = await decodeColourOf(blob(avif([heifProperty.av1C(10), heifProperty.nclx(9, 16, 9)])), 'avif');
    expect(pq).toEqual({ wide: true, hdr: 'pq' });
    expect(hdrDecodeNote(pq)).toMatch(/^This is an HDR photo \(PQ\)\. .*not kept\.$/);
    expect(hdrDecodeNote({ wide: true, hdr: 'hlg' })).toMatch(/\(HLG\)/);
    expect(hdrDecodeNote({ wide: true, hdr: null })).toBeNull();
  });

  it('draws a HEIC and a JPEG XL on the wide canvas, and a HEIF it cannot read too', async () => {
    expect(await decodeColourOf(blob(avif([])), 'heic')).toEqual({ wide: false, hdr: null });
    expect(await decodeColourOf(blob(new Uint8Array(64)), 'heic')).toEqual({ wide: true, hdr: null });
    expect(await decodeColourOf(blob(new Uint8Array(64)), 'jxl')).toEqual({ wide: true, hdr: null });
  });
});

describe('a format the browser cannot decode', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    forgetUndecodable();
  });

  it('says why for AVIF, HEIC and JPEG XL, and remembers the format for this page', async () => {
    vi.stubGlobal('createImageBitmap', () => Promise.reject(new DOMException('The source image could not be decoded.', 'InvalidStateError')));
    const failure = decodeBitmap(blob(new Uint8Array(8)), 'heic');
    await expect(failure).rejects.toBeInstanceOf(BrowserCannotDecodeError);
    await expect(failure).rejects.toThrow(/^This browser cannot open HEIC photos\. The original is kept in your library as it is\. Safari can open HEIC photos/);
    expect(isKnownUndecodable('heic')).toBe(true);
    expect(isKnownUndecodable('jxl')).toBe(false);
  });

  it("keeps the browser's own error for the formats every browser decodes", async () => {
    vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('Out of memory')));
    await expect(decodeBitmap(blob(new Uint8Array(8)), 'jpeg')).rejects.toThrow('Out of memory');
    expect(isKnownUndecodable('jpeg')).toBe(false);
  });
});
