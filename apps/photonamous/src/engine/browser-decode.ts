/**
 * How a photo that is not RAW reaches the engine through the browser's
 * decode (`createImageBitmap` drawn on a 2D canvas, which the engine
 * uploads), and what is said when the browser cannot decode it.
 *
 * Most photos are 8-bit sRGB, and an ordinary canvas holds them. A picture
 * with more than 8 bits or a wider gamut (an AVIF tagged Display P3 or
 * BT.2020, a 10-bit AVIF; a HEIC or JPEG XL, which are usually both) is
 * drawn on an sRGB canvas of half floats where the browser offers one
 * (`colorType: 'float16'`): it holds extended sRGB, values outside 0 to 1
 * for colours outside sRGB, which the engine's float upload keeps and the
 * working space decodes. Measured in Chromium's WebGL, Display P3 red
 * arrives as 1.093, -0.227, -0.149 and BT.2020 red as 1.248, -0.388,
 * -0.142. A canvas clips to its own gamut, half floats or not, so a
 * Display P3 canvas would clip BT.2020's red to P3's: it is only the
 * fallback (it keeps Display P3 at least). It is in half floats where the
 * half-float sRGB canvas clips a decoded picture to sRGB, as Chromium 145
 * does (there WebGL's upload also clamps an 8-bit Display P3 canvas to
 * sRGB, but not a half-float one), and of 8 bits where there are no half
 * floats.
 * An HDR picture (PQ or HLG) is tone-mapped to SDR by the browser's 2D
 * canvas: that is what is edited, and the Profile's note says so.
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

const HALF_FLOAT_SRGB = { colorSpace: 'srgb', colorType: 'float16' } as CanvasRenderingContext2DSettings;
const HALF_FLOAT_P3 = { colorSpace: 'display-p3', colorType: 'float16' } as CanvasRenderingContext2DSettings;
const DISPLAY_P3: CanvasRenderingContext2DSettings = { colorSpace: 'display-p3' };

let wideSettings: Promise<CanvasRenderingContext2DSettings> | null = null;

/** The 2D canvas settings for `colour`: the plain canvas, or extended sRGB in half floats where the browser keeps a wide picture on it, else Display P3 (`wideCanvasSettings`). */
export function decodeCanvasSettings(colour: DecodeColour): Promise<CanvasRenderingContext2DSettings | undefined> {
  if (!colour.wide) return Promise.resolve(undefined);
  wideSettings ??= wideCanvasSettings();
  return wideSettings;
}

/**
 * The half-float sRGB canvas where it holds a decoded picture's colours
 * outside sRGB: Display P3's red, drawn on it as an `ImageBitmap` (as
 * `decodeToCanvas` draws a photo), reads back with red above 1. Chromium
 * 145 makes the canvas (`colorType` says float16) but clips a bitmap drawn
 * on it to sRGB, though not a fill; Chromium 158 keeps it. Where it clips,
 * a Display P3 canvas in half floats; where there are no half floats, one
 * of 8 bits. A browser that cannot read the canvas back in floats is taken
 * at its word.
 */
async function wideCanvasSettings(): Promise<CanvasRenderingContext2DSettings> {
  const probe = document.createElement('canvas');
  probe.width = 1;
  probe.height = 1;
  // `colorType` is newer than TypeScript's DOM types; a browser without it ignores the member.
  const ctx = probe.getContext('2d', HALF_FLOAT_SRGB);
  const got = ctx?.getContextAttributes() as (CanvasRenderingContext2DSettings & { colorType?: string }) | undefined;
  if (!ctx || got?.colorType !== 'float16') return DISPLAY_P3;
  try {
    const red = await createImageBitmap(new ImageData(new Uint8ClampedArray([255, 0, 0, 255]), 1, 1, { colorSpace: 'display-p3' }));
    ctx.drawImage(red, 0, 0);
    red.close();
    // `pixelFormat` is newer than TypeScript's DOM types too: without it the read is 8-bit and says nothing.
    const data = ctx.getImageData(0, 0, 1, 1, { pixelFormat: 'rgba-float16' } as ImageDataSettings).data as unknown as ArrayLike<number>;
    if (data instanceof Uint8ClampedArray) return HALF_FLOAT_SRGB;
    return (data[0] ?? 0) > 1.01 ? HALF_FLOAT_SRGB : HALF_FLOAT_P3;
  } catch {
    return HALF_FLOAT_SRGB;
  }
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
