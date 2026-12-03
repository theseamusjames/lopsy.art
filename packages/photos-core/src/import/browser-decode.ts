/**
 * Formats whose pictures only the browser decodes, and what is said when
 * it cannot. Photonamous has no decoder of its own for AVIF, HEIC/HEIF or
 * JPEG XL: every current browser decodes AVIF; HEIC (HEVC, which carries
 * patent licensing) only Safari; JPEG XL Safari and some others. Such a
 * file is imported all the same (its original is kept untouched, with its
 * metadata read), and opens wherever the browser can decode it.
 */

import { formatLabel, type BrowserDecodedFormat } from '../library/formats';

export { BROWSER_DECODED_FORMATS, isBrowserDecoded, type BrowserDecodedFormat } from '../library/formats';

/** The sentence for a browser that cannot decode `format`: "This browser cannot open HEIC photos". */
export function cannotDecodeSentence(format: BrowserDecodedFormat): string {
  return `This browser cannot open ${formatLabel(format)} photos`;
}

/** What the person can do about it: the original is kept, and where it opens. */
export function cannotDecodeAdvice(format: BrowserDecodedFormat): string {
  const where =
    format === 'heic'
      ? 'Safari can open HEIC photos (their pictures are coded with HEVC, which other browsers do not decode)'
      : format === 'jxl'
        ? 'Safari, and other browsers that show JPEG XL, can open them'
        : 'every current browser can open AVIF photos: update this one, or use another';
  return `The original is kept in your library as it is. ${where}.`;
}

/** The import note of a photo imported without a preview because the browser cannot decode it. */
export function noPreviewNote(format: BrowserDecodedFormat): string {
  return `Imported without a preview: ${cannotDecodeSentence(format).replace(/^This/, 'this')}`;
}

/** The browser could not decode a picture of a format only some browsers decode. */
export class BrowserCannotDecodeError extends Error {
  constructor(readonly format: BrowserDecodedFormat) {
    super(`${cannotDecodeSentence(format)}. ${cannotDecodeAdvice(format)}`);
    this.name = 'BrowserCannotDecodeError';
  }
}
