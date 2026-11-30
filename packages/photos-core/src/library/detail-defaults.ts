/**
 * The sharpening and noise reduction a photo opens with. A RAW photo opens
 * with a modest capture sharpening and enough colour-noise reduction for
 * its ISO; any other photo with none. The recipe holds these as null until
 * the person sets them (`recipe.ts`), and `detailOf` is the one place that
 * turns a null into this photo's number.
 */

import { RAW_FORMATS } from '../import/pairs';
import type { Recipe } from './recipe';
import type { Asset, ImageFormat } from './types';

/** What a photo's defaults depend on. */
export interface PhotoFacts {
  readonly format: ImageFormat;
  /** The ISO the photo was taken at, when the file says. */
  readonly iso: number | null;
}

/** A photo's facts from its asset record. */
export function photoFacts(asset: Pick<Asset, 'format' | 'exposure'>): PhotoFacts {
  return { format: asset.format, iso: asset.exposure?.iso ?? null };
}

export function isRawFormat(format: ImageFormat): boolean {
  return RAW_FORMATS.has(format);
}

/** The values of the four leaves whose default is the photo's own. */
export interface DetailDefaults {
  /** `sharpness.amount`. */
  readonly sharpen: number;
  /** `sharpness.edges`. */
  readonly edges: number;
  /** `noise.luminance`. */
  readonly noise: number;
  /** `noise.color`. */
  readonly colorNoise: number;
}

export interface DetailDefaultsRow extends DetailDefaults {
  readonly iso: number;
}

/**
 * A RAW photo's defaults by ISO, a row for each stop. Tuned by eye on real
 * files, and may change: retuning is an edit to this table alone. Between
 * rows a value is interpolated in stops (log2 of the ISO); below the first
 * row it is the first, above the last the last.
 */
export const RAW_DETAIL_DEFAULTS: readonly DetailDefaultsRow[] = [
  { iso: 400, sharpen: 40, edges: 0, noise: 0, colorNoise: 25 },
  { iso: 800, sharpen: 40, edges: 10, noise: 0, colorNoise: 30 },
  { iso: 1600, sharpen: 40, edges: 20, noise: 10, colorNoise: 35 },
  { iso: 3200, sharpen: 35, edges: 30, noise: 15, colorNoise: 40 },
  { iso: 6400, sharpen: 35, edges: 40, noise: 20, colorNoise: 45 },
  { iso: 12800, sharpen: 30, edges: 50, noise: 25, colorNoise: 50 },
  { iso: 25600, sharpen: 30, edges: 60, noise: 30, colorNoise: 60 },
];

/** Where an ISO the file does not give is taken to be: the table's first row. */
const UNKNOWN_ISO = 400;

const NONE: DetailDefaults = { sharpen: 0, edges: 0, noise: 0, colorNoise: 0 };

/** The photo's defaults: none for no photo (an area's own effects) and for a photo that is not RAW. */
export function detailDefaults(facts: PhotoFacts | null): DetailDefaults {
  if (facts === null || !isRawFormat(facts.format)) return NONE;
  const iso = facts.iso !== null && Number.isFinite(facts.iso) && facts.iso > 0 ? facts.iso : UNKNOWN_ISO;
  const rows = RAW_DETAIL_DEFAULTS;
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (first === undefined || last === undefined) return NONE;
  if (iso <= first.iso) return pick(first);
  if (iso >= last.iso) return pick(last);
  const i = rows.findIndex((row) => row.iso > iso);
  const hi = rows[i];
  const lo = rows[i - 1];
  if (lo === undefined || hi === undefined) return pick(last);
  const t = Math.log2(iso / lo.iso) / Math.log2(hi.iso / lo.iso);
  const at = (key: keyof DetailDefaults): number => Math.round(lo[key] + (hi[key] - lo[key]) * t);
  return { sharpen: at('sharpen'), edges: at('edges'), noise: at('noise'), colorNoise: at('colorNoise') };
}

function pick(row: DetailDefaultsRow): DetailDefaults {
  return { sharpen: row.sharpen, edges: row.edges, noise: row.noise, colorNoise: row.colorNoise };
}

/** A recipe's sharpening and noise reduction as numbers. */
export interface ResolvedDetail {
  readonly amount: number;
  readonly radius: number;
  readonly edges: number;
  readonly luminance: number;
  readonly color: number;
  readonly detail: number;
}

/**
 * The recipe's sharpening and noise reduction for this photo: each leaf
 * left null is the photo's default. The one resolver: nothing else puts a
 * number in place of a null.
 */
export function detailOf(recipe: Recipe, facts: PhotoFacts | null): ResolvedDetail {
  const d = detailDefaults(facts);
  const { amount, radius, edges } = recipe.sharpness;
  const { luminance, color, detail } = recipe.noise;
  return {
    amount: amount ?? d.sharpen,
    radius,
    edges: edges ?? d.edges,
    luminance: luminance ?? d.noise,
    color: color ?? d.colorNoise,
    detail,
  };
}
