/**
 * The playground's manifest: the sample photos a visitor at /playground
 * edits without an account, in the order they were chosen. Each photo
 * names its original and two previews by URL (relative to the manifest),
 * and carries what the library shows of it (size, camera, capture time).
 *
 * Made by `apps/photonamous/scripts/playground-set.mjs` from a folder of
 * originals; never written by hand. It never holds a GPS position, a
 * serial number or an owner's name: the tool leaves them out and says
 * which files carry them.
 */

import { IMAGE_FORMATS, MIME_TYPES, type ImageFormat } from '../library/formats';
import { localDateTime, localDateTimeParts, type LocalDateTime } from '../import/capture-time';
import { normalizeOrientation, type Orientation } from '../library/orientation';
import type { CameraInfo, ExposureInfo } from '../library/types';

export const PLAYGROUND_MANIFEST_VERSION = 1;

export interface PlaygroundPreview {
  /** Absolute once parsed; relative to the manifest in the file. */
  readonly url: string;
  readonly width: number;
  readonly height: number;
  readonly byteSize: number;
}

export interface PlaygroundPhoto {
  /** Stable for the photo across new manifests: letters, digits and hyphens. */
  readonly id: string;
  readonly fileName: string;
  readonly format: ImageFormat;
  readonly mimeType: string;
  readonly byteSize: number;
  /** Lower-case hex SHA-256 of the original. */
  readonly sha256: string;
  /** Oriented size, when known. */
  readonly width: number | null;
  readonly height: number | null;
  readonly orientation: Orientation;
  /** The camera's local time, as the library keeps it. */
  readonly capturedAt: LocalDateTime | null;
  readonly camera: CameraInfo | null;
  readonly lens: string | null;
  readonly exposure: ExposureInfo | null;
  /** The original's URL. */
  readonly original: string;
  /** About 512 pixels on the long edge, for the grid and the filmstrip. */
  readonly thumb: PlaygroundPreview;
  /** About 2048, shown at once while the original downloads. */
  readonly screen: PlaygroundPreview;
}

export interface PlaygroundManifest {
  readonly version: typeof PLAYGROUND_MANIFEST_VERSION;
  /** Changes whenever the set does. */
  readonly id: string;
  /** In the order they were chosen: the first opens first. */
  readonly photos: readonly PlaygroundPhoto[];
}

/** A manifest this build cannot read. Its message is for the person. */
export class PlaygroundManifestError extends Error {
  constructor(detail: string) {
    super(`The playground’s list of photos could not be read (${detail}).`);
    this.name = 'PlaygroundManifestError';
  }
}

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const SHA = /^[0-9a-f]{64}$/;
const FORMATS: ReadonlySet<string> = new Set(IMAGE_FORMATS);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown, what: string, max = 500): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > max) throw new PlaygroundManifestError(`${what} is missing`);
  return value;
}

function optionalText(value: unknown, max = 200): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= max ? value : null;
}

function count(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new PlaygroundManifestError(`${what} is not a size`);
  return value;
}

function optionalSize(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

function captureTime(value: unknown): LocalDateTime | null {
  const parts = localDateTimeParts(optionalText(value, 40));
  return parts ? localDateTime(parts) : null;
}

function optionalNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** A URL from the manifest, resolved against it; only http(s), and never with credentials in it. */
function url(value: unknown, base: string, what: string): string {
  const raw = text(value, what, 2000);
  let resolved: URL;
  try {
    resolved = new URL(raw, base);
  } catch {
    throw new PlaygroundManifestError(`${what} is not a URL`);
  }
  if ((resolved.protocol !== 'https:' && resolved.protocol !== 'http:') || resolved.username || resolved.password) {
    throw new PlaygroundManifestError(`${what} is not a web address`);
  }
  return resolved.href;
}

function preview(value: unknown, base: string, what: string): PlaygroundPreview {
  if (!isRecord(value)) throw new PlaygroundManifestError(`${what} is missing`);
  return {
    url: url(value.url, base, what),
    width: count(value.width, what),
    height: count(value.height, what),
    byteSize: count(value.byteSize, what),
  };
}

function camera(value: unknown): CameraInfo | null {
  if (!isRecord(value)) return null;
  const make = optionalText(value.make);
  const model = optionalText(value.model);
  return make !== null && model !== null ? { make, model } : null;
}

function exposure(value: unknown): ExposureInfo | null {
  if (!isRecord(value)) return null;
  return {
    iso: optionalNumber(value.iso),
    shutter: optionalText(value.shutter, 20),
    aperture: optionalNumber(value.aperture),
    focalLength: optionalNumber(value.focalLength),
  };
}

function photo(value: unknown, base: string, index: number): PlaygroundPhoto {
  const where = `photo ${index + 1}`;
  if (!isRecord(value)) throw new PlaygroundManifestError(`${where} is not a photo`);
  const id = text(value.id, `${where}’s id`, 64);
  if (!ID.test(id)) throw new PlaygroundManifestError(`${where}’s id is not one`);
  const format = text(value.format, `${where}’s format`, 20);
  if (!FORMATS.has(format)) throw new PlaygroundManifestError(`${where}’s format is unknown`);
  const sha256 = text(value.sha256, `${where}’s checksum`, 64);
  if (!SHA.test(sha256)) throw new PlaygroundManifestError(`${where}’s checksum is not one`);
  const imageFormat = format as ImageFormat;
  return {
    id,
    fileName: text(value.fileName, `${where}’s name`, 255),
    format: imageFormat,
    mimeType: optionalText(value.mimeType, 100) ?? MIME_TYPES[imageFormat],
    byteSize: count(value.byteSize, `${where}’s size`),
    sha256,
    width: optionalSize(value.width),
    height: optionalSize(value.height),
    orientation: normalizeOrientation(optionalNumber(value.orientation)),
    capturedAt: captureTime(value.capturedAt),
    camera: camera(value.camera),
    lens: optionalText(value.lens),
    exposure: exposure(value.exposure),
    original: url(value.original, base, `${where}’s original`),
    thumb: preview(value.thumb, base, `${where}’s thumbnail`),
    screen: preview(value.screen, base, `${where}’s preview`),
  };
}

/**
 * The manifest at `manifestUrl`, checked, with every URL made absolute.
 * Throws `PlaygroundManifestError` for one this build cannot use; a photo
 * listed twice is kept once.
 */
export function parsePlaygroundManifest(json: unknown, manifestUrl: string): PlaygroundManifest {
  if (!isRecord(json)) throw new PlaygroundManifestError('it is not a list');
  if (json.version !== PLAYGROUND_MANIFEST_VERSION) throw new PlaygroundManifestError('it was made for another version of the app');
  const id = text(json.id, 'its id', 100);
  if (!Array.isArray(json.photos) || json.photos.length === 0) throw new PlaygroundManifestError('it lists no photos');
  const seen = new Set<string>();
  const photos: PlaygroundPhoto[] = [];
  json.photos.forEach((value: unknown, index: number) => {
    const parsed = photo(value, manifestUrl, index);
    if (seen.has(parsed.id)) return;
    seen.add(parsed.id);
    photos.push(parsed);
  });
  return { version: PLAYGROUND_MANIFEST_VERSION, id, photos };
}
