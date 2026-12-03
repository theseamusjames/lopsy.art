/**
 * The Kelvin scales of RAW photos this page has described, for XMP
 * sidecars (photos-core `exportSidecars`' `kelvinScaleFor`): a sidecar
 * writes a RAW's white balance in Kelvin only with the photo's scale, and
 * the scale comes from the engine's description of the RAW, which only
 * opening the photo gives. A photo not opened since the page loaded, or
 * one whose camera reads Kelvin another way (a measured white), has none,
 * and its sidecar says As Shot.
 */

import type { Asset, AssetId } from '@lopsy/photos-core/library/types';
import type { KelvinScale } from '@lopsy/photos-core/xmp/crs-mapping';

/** The part of the Edit view's Kelvin readout (engine/white-balance.ts `KelvinReadout`) a scale is read from. */
export interface FittedReadout {
  readonly kind: 'fitted' | 'measured';
  readonly asShotKelvin: number;
  kelvinFor(temperature: number, tint: number): number | null;
}

/** A Temperature far enough from 0 to read the slope at full precision. */
const PROBE = 100;
/** Photos remembered, oldest forgotten first: a scale is three numbers. */
const KEPT = 20_000;

const scales = new Map<AssetId, KelvinScale>();

/**
 * The scale a fitted readout was made from, `kelvin = 1e6 / (miredAtZero +
 * miredPerUnit · temperature)`; null for a measured one, which has no
 * scale, or one that gives no Kelvin.
 */
export function scaleOfReadout(readout: FittedReadout | null): KelvinScale | null {
  if (!readout || readout.kind !== 'fitted' || !(readout.asShotKelvin > 0)) return null;
  const probed = readout.kelvinFor(PROBE, 0);
  if (probed === null || !(probed > 0)) return null;
  const miredAtZero = 1e6 / readout.asShotKelvin;
  const miredPerUnit = (1e6 / probed - miredAtZero) / PROBE;
  return Number.isFinite(miredPerUnit) && miredPerUnit !== 0 ? { asShotKelvin: readout.asShotKelvin, miredAtZero, miredPerUnit } : null;
}

/** Keeps the photo's scale as the Edit view read it from the engine (or forgets it when the readout has none). */
export function rememberKelvinScale(assetId: AssetId, readout: FittedReadout | null): void {
  const scale = scaleOfReadout(readout);
  scales.delete(assetId);
  if (scale === null) return;
  scales.set(assetId, scale);
  if (scales.size > KEPT) {
    const oldest = scales.keys().next().value;
    if (oldest !== undefined) scales.delete(oldest);
  }
}

/** The photo's scale, when this page has described it: `exportSidecars`' `kelvinScaleFor`. */
export function kelvinScaleFor(asset: Pick<Asset, 'id'>): KelvinScale | null {
  return scales.get(asset.id) ?? null;
}
