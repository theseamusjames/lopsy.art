import { describe, expect, it } from 'vitest';
import {
  BROWSER_DECODED_FORMATS,
  IMAGE_FORMATS,
  IMPORTABLE_MIME_TYPES,
  MIME_TYPES,
  PAIRED_PICTURE_FORMATS,
  PHOTO_EXTENSIONS,
  PHOTO_FORMATS,
  RAW_FORMATS,
  formatFromExtension,
  formatFromFileName,
  formatFromMimeType,
  formatInfo,
  formatLabel,
  isImageFormat,
  photoAccept,
} from './formats';

describe('the one format definition', () => {
  it('classifies every format', () => {
    for (const format of IMAGE_FORMATS) {
      const info = formatInfo(format);
      expect(['raw', 'picture', 'document']).toContain(info.kind);
      expect(info.extensions.length).toBeGreaterThan(0);
      expect(formatLabel(format)).not.toBe('');
      expect(formatFromMimeType(MIME_TYPES[format])).toBe(format);
      for (const ext of info.extensions) expect(formatFromExtension(ext)).toBe(format);
      for (const mime of info.otherMimeTypes) expect(formatFromMimeType(mime)).toBe(format);
      expect(RAW_FORMATS.has(format)).toBe(info.kind === 'raw');
      expect((PHOTO_FORMATS as readonly string[]).includes(format)).toBe(info.kind !== 'document');
      if (info.browserDecoded || info.pairsWithRaw) expect(info.kind).toBe('picture');
    }
  });

  it('gives each extension and MIME type to one format', () => {
    const extensions = IMAGE_FORMATS.flatMap((f) => formatInfo(f).extensions);
    expect(new Set(extensions).size).toBe(extensions.length);
    const mimes = IMAGE_FORMATS.flatMap((f) => [formatInfo(f).mimeType, ...formatInfo(f).otherMimeTypes]);
    expect(new Set(mimes).size).toBe(mimes.length);
  });

  it('derives the lists the app uses', () => {
    expect([...RAW_FORMATS]).toEqual(['raf', 'dng', 'arw', 'cr2', 'nef']);
    expect(BROWSER_DECODED_FORMATS).toEqual(['avif', 'heic', 'jxl']);
    expect([...PAIRED_PICTURE_FORMATS]).toEqual(['jpeg', 'heic']);
    expect(PHOTO_EXTENSIONS.has('lopsy')).toBe(false);
    expect(PHOTO_EXTENSIONS.has('hif')).toBe(true);
    expect(IMPORTABLE_MIME_TYPES).toContain('image/heif');
    expect(IMPORTABLE_MIME_TYPES).toContain('application/octet-stream');
    expect(photoAccept(['.xmp'])).toBe(
      '.raf,.dng,.arw,.cr2,.nef,.jpg,.jpeg,.png,.webp,.avif,.heic,.heif,.hif,.jxl,.xmp,image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,image/jxl',
    );
  });

  it('reads names, extensions and types loosely and refuses anything else', () => {
    expect(formatFromFileName('Trip/DSCF0001.RAF')).toBe('raf');
    expect(formatFromFileName('.jpg')).toBeNull();
    expect(formatFromFileName('README')).toBeNull();
    expect(formatFromExtension('.JPG')).toBe('jpeg');
    expect(formatFromMimeType('image/jpeg; charset=binary')).toBe('jpeg');
    expect(formatFromMimeType('application/octet-stream')).toBeNull();
    expect(isImageFormat('constructor')).toBe(false);
    expect(isImageFormat('toString')).toBe(false);
    expect(isImageFormat('jxl')).toBe(true);
    expect(formatFromExtension('constructor')).toBeNull();
  });
});
