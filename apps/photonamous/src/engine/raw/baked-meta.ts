/**
 * What the engine's baked decode (`decodeAndUploadRawBaked`) says about the
 * picture it uploaded: one shape for every format
 * (`lopsy_engine::commands::layer::BakedMeta`), read and checked here
 * rather than cast, as `raw-format.ts` reads a RAW description.
 */

/** The parts of the baked decode's answer the app reads. */
export interface BakedMeta {
  /** The layer's size: the picture's own, or reduced to fit the GPU's textures. */
  readonly width: number;
  readonly height: number;
  /** The picture's own size: `width` and `height` unless the decode reduced it. */
  readonly fullWidth: number;
  readonly fullHeight: number;
  /** The sentence to show when the colour is approximate; null when it is not, or there is none. */
  readonly colorNote: string | null;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isCount(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v > 0;
}

/** Reads the baked decode's JSON; throws when it is not a picture the app can show. */
export function parseBakedMeta(json: string): BakedMeta {
  const raw: unknown = JSON.parse(json);
  if (!isRecord(raw)) throw new Error('The RAW decode answered with no description');
  const { width, height, fullWidth, fullHeight } = raw;
  if (!isCount(width) || !isCount(height)) throw new Error('The RAW file decoded to an empty image');
  const isReduced = isCount(fullWidth) && isCount(fullHeight);
  const note = raw.colorApproximate === true && typeof raw.colorNote === 'string' && raw.colorNote !== '' ? raw.colorNote : null;
  return {
    width,
    height,
    fullWidth: isReduced ? fullWidth : width,
    fullHeight: isReduced ? fullHeight : height,
    colorNote: note,
  };
}
