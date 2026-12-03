/**
 * The one definition of the file formats the library holds. Every list of
 * formats, extensions, MIME types, file-picker filters and format names in
 * photos-core and the app is derived from `FORMATS` below: a new format is
 * one entry here (and its decoder), not a hunt through a dozen files.
 *
 * Kinds:
 * - 'raw': a camera RAW the engine develops through its RAW interface;
 * - 'picture': a finished picture (JPEG, PNG, WebP, AVIF, HEIC, JPEG XL);
 * - 'document': a Lopsy document, kept in the library but never imported as a photo.
 */

export type FormatKind = 'raw' | 'picture' | 'document';

export interface FormatInfo {
  readonly kind: FormatKind;
  /** The MIME type the library stores the original under. */
  readonly mimeType: string;
  /** Other MIME types a file of this format may carry in someone's storage. */
  readonly otherMimeTypes: readonly string[];
  /** File-name extensions, lower case, without the dot; the first is the usual one. */
  readonly extensions: readonly string[];
  /** What people call it, in the Info panel and in sentences: 'RAF', 'JPEG XL'. */
  readonly label: string;
  /** Only the browser decodes its pictures (Photonamous has no decoder of its own). */
  readonly browserDecoded: boolean;
  /** The camera's own picture beside a RAW (a RAW+JPEG or RAW+HEIF pair) may be one. */
  readonly pairsWithRaw: boolean;
}

const FORMATS = {
  raf: { kind: 'raw', mimeType: 'image/x-fuji-raf', otherMimeTypes: [], extensions: ['raf'], label: 'RAF', browserDecoded: false, pairsWithRaw: false },
  dng: { kind: 'raw', mimeType: 'image/x-adobe-dng', otherMimeTypes: [], extensions: ['dng'], label: 'DNG', browserDecoded: false, pairsWithRaw: false },
  arw: { kind: 'raw', mimeType: 'image/x-sony-arw', otherMimeTypes: [], extensions: ['arw'], label: 'ARW', browserDecoded: false, pairsWithRaw: false },
  cr2: { kind: 'raw', mimeType: 'image/x-canon-cr2', otherMimeTypes: [], extensions: ['cr2'], label: 'CR2', browserDecoded: false, pairsWithRaw: false },
  nef: { kind: 'raw', mimeType: 'image/x-nikon-nef', otherMimeTypes: [], extensions: ['nef'], label: 'NEF', browserDecoded: false, pairsWithRaw: false },
  jpeg: { kind: 'picture', mimeType: 'image/jpeg', otherMimeTypes: [], extensions: ['jpg', 'jpeg'], label: 'JPEG', browserDecoded: false, pairsWithRaw: true },
  png: { kind: 'picture', mimeType: 'image/png', otherMimeTypes: [], extensions: ['png'], label: 'PNG', browserDecoded: false, pairsWithRaw: false },
  webp: { kind: 'picture', mimeType: 'image/webp', otherMimeTypes: [], extensions: ['webp'], label: 'WEBP', browserDecoded: false, pairsWithRaw: false },
  avif: { kind: 'picture', mimeType: 'image/avif', otherMimeTypes: [], extensions: ['avif'], label: 'AVIF', browserDecoded: true, pairsWithRaw: false },
  // Every HEIF that is not AVIF is import's 'heic' (heif.ts tells them apart by their brands).
  heic: {
    kind: 'picture',
    mimeType: 'image/heic',
    otherMimeTypes: ['image/heif'],
    extensions: ['heic', 'heif', 'hif'],
    label: 'HEIC',
    browserDecoded: true,
    pairsWithRaw: true,
  },
  jxl: { kind: 'picture', mimeType: 'image/jxl', otherMimeTypes: [], extensions: ['jxl'], label: 'JPEG XL', browserDecoded: true, pairsWithRaw: false },
  lopsy: { kind: 'document', mimeType: 'application/x-lopsy', otherMimeTypes: [], extensions: ['lopsy'], label: 'LOPSY', browserDecoded: false, pairsWithRaw: false },
} as const satisfies Readonly<Record<string, FormatInfo>>;

export type ImageFormat = keyof typeof FORMATS;

/** Every format, in the order lists show them (RAWs first). */
export const IMAGE_FORMATS: readonly ImageFormat[] = Object.keys(FORMATS) as ImageFormat[];

type FormatsWhere<K extends keyof FormatInfo, V> = { [F in ImageFormat]: (typeof FORMATS)[F][K] extends V ? F : never }[ImageFormat];

export type RawFormat = FormatsWhere<'kind', 'raw'>;
/** Formats whose pictures only the browser decodes: AVIF, HEIC/HEIF, JPEG XL. */
export type BrowserDecodedFormat = FormatsWhere<'browserDecoded', true>;
/** Formats import takes as photos: every one but Lopsy documents. */
export type PhotoFormat = Exclude<ImageFormat, FormatsWhere<'kind', 'document'>>;

export function formatInfo(format: ImageFormat): FormatInfo {
  return FORMATS[format];
}

export function isImageFormat(value: unknown): value is ImageFormat {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(FORMATS, value);
}

export const RAW_FORMATS: ReadonlySet<ImageFormat> = new Set(IMAGE_FORMATS.filter((f) => FORMATS[f].kind === 'raw'));
export const PHOTO_FORMATS: readonly PhotoFormat[] = IMAGE_FORMATS.filter((f): f is PhotoFormat => FORMATS[f].kind !== 'document');
export const BROWSER_DECODED_FORMATS: readonly BrowserDecodedFormat[] = IMAGE_FORMATS.filter(
  (f): f is BrowserDecodedFormat => FORMATS[f].browserDecoded,
);
/** The formats of the camera's own picture beside its RAW: JPEG, or HEIF (import's 'heic'). */
export const PAIRED_PICTURE_FORMATS: ReadonlySet<ImageFormat> = new Set(IMAGE_FORMATS.filter((f) => FORMATS[f].pairsWithRaw));

export function isRawFormat(format: ImageFormat): format is RawFormat {
  return RAW_FORMATS.has(format);
}

export function isBrowserDecoded(format: ImageFormat): format is BrowserDecodedFormat {
  return FORMATS[format].browserDecoded;
}

/** What people call `format`: its extension in capitals, JPEG XL in words. */
export function formatLabel(format: ImageFormat): string {
  return FORMATS[format].label;
}

/** The MIME type each format's original is stored under. */
export const MIME_TYPES: Readonly<Record<ImageFormat, string>> = Object.fromEntries(
  IMAGE_FORMATS.map((f) => [f, FORMATS[f].mimeType]),
) as Record<ImageFormat, string>;

const BY_EXTENSION: ReadonlyMap<string, ImageFormat> = new Map(
  IMAGE_FORMATS.flatMap((f) => FORMATS[f].extensions.map((ext) => [ext, f] as const)),
);
const BY_MIME_TYPE: ReadonlyMap<string, ImageFormat> = new Map(
  IMAGE_FORMATS.flatMap((f) => [FORMATS[f].mimeType, ...FORMATS[f].otherMimeTypes].map((mime) => [mime, f] as const)),
);

/** The format an extension names (with or without its dot, any case); null for any other. */
export function formatFromExtension(extension: string): ImageFormat | null {
  return BY_EXTENSION.get(extension.replace(/^\./, '').toLowerCase()) ?? null;
}

/** The lower-case extension of a file name or path, without its dot; '' with none. */
export function extensionOf(name: string): string {
  const file = name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1);
  const dot = file.lastIndexOf('.');
  return dot <= 0 ? '' : file.slice(dot + 1).toLowerCase();
}

/** The format a file name's extension names; null with no extension or another one. The bytes still decide what a file is. */
export function formatFromFileName(name: string): ImageFormat | null {
  const ext = extensionOf(name);
  return ext === '' ? null : formatFromExtension(ext);
}

/** The format a MIME type names; null for any other (`application/octet-stream` included). */
export function formatFromMimeType(type: string): ImageFormat | null {
  return BY_MIME_TYPE.get(type.split(';')[0]?.trim().toLowerCase() ?? '') ?? null;
}

/** The extensions of photo files (no dot): what an import sheet counts as a photo by name. */
export const PHOTO_EXTENSIONS: ReadonlySet<string> = new Set(PHOTO_FORMATS.flatMap((f) => FORMATS[f].extensions));
export const RAW_EXTENSIONS: ReadonlySet<string> = new Set([...RAW_FORMATS].flatMap((f) => FORMATS[f].extensions));
/** The extensions of the camera's own picture beside a RAW. */
export const PAIRED_PICTURE_EXTENSIONS: ReadonlySet<string> = new Set([...PAIRED_PICTURE_FORMATS].flatMap((f) => FORMATS[f].extensions));

/**
 * The MIME types a file that import reads may carry in someone's storage:
 * each format's own and its others (a Lopsy document too, which import
 * refuses with a sentence of its own), and `application/octet-stream`,
 * which is what a file has when whatever put it there did not know its
 * type. A storage picker is filtered to these; the magic bytes still
 * decide what a picked file is.
 */
export const IMPORTABLE_MIME_TYPES: readonly string[] = [
  ...new Set(IMAGE_FORMATS.flatMap((f) => [FORMATS[f].mimeType, ...FORMATS[f].otherMimeTypes])),
  'application/octet-stream',
];

/**
 * A file input's `accept` for photos: every photo extension, then the
 * picture MIME types a browser knows (a RAW's private type means nothing to
 * a file chooser). `extra` adds extensions (with their dot), such as `.xmp`.
 */
export function photoAccept(extra: readonly string[] = []): string {
  const extensions = PHOTO_FORMATS.flatMap((f) => FORMATS[f].extensions.map((ext) => `.${ext}`));
  const mimeTypes = PHOTO_FORMATS.filter((f) => FORMATS[f].kind === 'picture').flatMap((f) => [
    FORMATS[f].mimeType,
    ...FORMATS[f].otherMimeTypes,
  ]);
  return [...extensions, ...extra, ...mimeTypes].join(',');
}
