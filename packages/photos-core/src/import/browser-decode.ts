/**
 * Formats whose pictures only the browser decodes, and what is said when
 * it cannot. Photonamous has no decoder of its own for AVIF, HEIC/HEIF or
 * JPEG XL: every current browser decodes AVIF; HEIC (HEVC, which carries
 * patent licensing) only Safari; JPEG XL Safari and some others. Such a
 * file is imported all the same (its original is kept untouched, with its
 * metadata read), and opens wherever the browser can decode it.
 */

import type { ImageFormat } from '../library/types';

export type BrowserDecodedFormat = 'avif' | 'heic' | 'jxl';

/** What people call each format, in sentences shown to them. */
export const BROWSER_FORMAT_NAMES: Readonly<Record<BrowserDecodedFormat, string>> = {
  avif: 'AVIF',
  heic: 'HEIC',
  jxl: 'JPEG XL',
};

export function isBrowserDecoded(format: ImageFormat): format is BrowserDecodedFormat {
  return format === 'avif' || format === 'heic' || format === 'jxl';
}

/** The sentence for a browser that cannot decode `format`: "This browser cannot open HEIC photos". */
export function cannotDecodeSentence(format: BrowserDecodedFormat): string {
  return `This browser cannot open ${BROWSER_FORMAT_NAMES[format]} photos`;
}

/** The import note of a photo imported without a preview because the browser cannot decode it. */
export function noPreviewNote(format: BrowserDecodedFormat): string {
  return `Imported without a preview: ${cannotDecodeSentence(format).replace(/^This/, 'this')}`;
}

/** The browser could not decode a picture of a format only some browsers decode. */
export class BrowserCannotDecodeError extends Error {
  constructor(readonly format: BrowserDecodedFormat) {
    super(cannotDecodeSentence(format));
    this.name = 'BrowserCannotDecodeError';
  }
}
