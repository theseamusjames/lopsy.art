/**
 * How a photo that is not RAW reaches the engine through the browser's
 * decode (`createImageBitmap` drawn on a 2D canvas, which the engine
 * uploads), and what is said when the browser cannot decode it.
 *
 * Most photos are 8-bit sRGB, and an ordinary canvas holds them. A picture
 * with more than 8 bits or a wider gamut (an AVIF tagged Display P3 or
 * BT.2020, a 10-bit AVIF; a HEIC or JPEG XL, which are usually both) is
 * drawn on a Display P3 canvas of half floats where the browser offers one
 * (`colorType: 'float16'`), else a Display P3 one: the engine's float
 * upload then takes its colours as extended sRGB values, outside 0 to 1
 * where they are outside sRGB, and the working space keeps them (measured
 * in Chromium's WebGL: P3 red arrives as 1.093, -0.227, -0.150). An HDR
 * picture (PQ or HLG) is tone-mapped to SDR by the browser's 2D canvas:
 * that is what is edited, and the Profile's note says so.
 */

import type { ImageFormat } from '@lopsy/photos-core/library/types';
import { heifHdrTransfer, heifNeedsWideDecode, readHeif } from '@lopsy/photos-core/import/heif';
import { BrowserCannotDecodeError, isBrowserDecoded } from '@lopsy/photos-core/import/browser-decode';

/** Enough of a HEIF file for its `meta` box, which writers put before the picture's data. */
const HEAD_BYTES = 512 * 1024;

export interface DecodeColour {
  /** Draw on the wide canvas (`decodeCanvasSettings`). */
  readonly wide: boolean;
  /** The file's HDR transfer, when it says one; the 2D canvas gives its SDR rendering. */
  readonly hdr: 'pq' | 'hlg' | null;
}

const PLAIN: DecodeColour = { wide: false, hdr: null };

/**
 * What the file says of its colour, for the formats that can carry more
 * than an 8-bit sRGB canvas holds. JPEG, PNG and WebP keep the plain
 * canvas they always had (a 16-bit PNG has the engine's own decoder).
 */
export async function decodeColourOf(source: Blob, format: ImageFormat): Promise<DecodeColour> {
  if (format === 'jxl') return { wide: true, hdr: null };
  if (format !== 'avif' && format !== 'heic') return PLAIN;
  const heif = readHeif(new Uint8Array(await source.slice(0, HEAD_BYTES).arrayBuffer()));
  // A HEIF whose meta box is not in its first part (or is damaged): the wide canvas loses nothing.
  if (!heif || heif.width === null) return { wide: true, hdr: null };
  return { wide: heifNeedsWideDecode(heif), hdr: heifHdrTransfer(heif) };
}

let wideSettings: CanvasRenderingContext2DSettings | null = null;

/** The 2D canvas settings for `colour`: the plain canvas, or Display P3 in half floats where the browser has them. */
export function decodeCanvasSettings(colour: DecodeColour): CanvasRenderingContext2DSettings | undefined {
  if (!colour.wide) return undefined;
  if (wideSettings) return wideSettings;
  const probe = document.createElement('canvas');
  probe.width = 1;
  probe.height = 1;
  // `colorType` is newer than TypeScript's DOM types; a browser without it ignores the member.
  const asked = { colorSpace: 'display-p3', colorType: 'float16' } as CanvasRenderingContext2DSettings;
  const got = probe.getContext('2d', asked)?.getContextAttributes() as (CanvasRenderingContext2DSettings & { colorType?: string }) | undefined;
  wideSettings = got?.colorType === 'float16' ? asked : { colorSpace: 'display-p3' };
  return wideSettings;
}

/** The colour note of an HDR file edited through the browser's SDR rendering. */
export function hdrDecodeNote(colour: DecodeColour): string | null {
  if (colour.hdr === null) return null;
  return `This is an HDR photo (${colour.hdr === 'pq' ? 'PQ' : 'HLG'}). The browser gives it to the editor as SDR, so its highlights above white are not kept.`;
}

/** Formats this page's browser has failed to decode: not asked again (a HEIC outside Safari). */
const undecodable = new Set<ImageFormat>();

/**
 * Whether this browser is known, from an earlier try in this page load,
 * not to decode `format`: then a photo of it is not downloaded to be
 * tried again (the Edit view says why at once; previews are not made).
 */
export function isKnownUndecodable(format: ImageFormat): boolean {
  return undecodable.has(format);
}

/**
 * `createImageBitmap(source)`; for a format only the browser decodes
 * (AVIF, HEIC, JPEG XL) a failure is `BrowserCannotDecodeError`, whose
 * sentence says why and what to do, and the format is remembered
 * (`isKnownUndecodable`).
 */
export async function decodeBitmap(source: Blob, format: ImageFormat | null): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(source);
  } catch (error) {
    if (format === null || !isBrowserDecoded(format)) throw error;
    undecodable.add(format);
    throw new BrowserCannotDecodeError(format);
  }
}

/** Forgets what `isKnownUndecodable` learned; for tests. */
export function forgetUndecodable(): void {
  undecodable.clear();
}
