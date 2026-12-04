import { describe, expect, it } from 'vitest';
import { readId } from '@lopsy/photos-core/core/id';
import type { AssetId } from '@lopsy/photos-core/library/types';
import { fittedReadout, type KelvinReadout } from '../engine/white-balance';
import { kelvinScaleFor, rememberKelvinScale, scaleOfReadout } from './kelvin-scales';

const SCALE = { asShotKelvin: 5200, miredAtZero: 1e6 / 5200, miredPerUnit: 0.9 };

describe('Kelvin scales for sidecars', () => {
  it('reads back the scale a fitted readout was made from', () => {
    const scale = scaleOfReadout(fittedReadout(SCALE));
    expect(scale?.asShotKelvin).toBe(5200);
    expect(scale?.miredAtZero).toBeCloseTo(SCALE.miredAtZero, 9);
    expect(scale?.miredPerUnit).toBeCloseTo(SCALE.miredPerUnit, 9);
  });

  it('has none for a measured white, or none at all', () => {
    const measured: KelvinReadout = { ...fittedReadout(SCALE), kind: 'measured' };
    expect(scaleOfReadout(measured)).toBeNull();
    expect(scaleOfReadout(null)).toBeNull();
    expect(scaleOfReadout({ ...fittedReadout(SCALE), kelvinFor: () => null })).toBeNull();
  });

  it('remembers a photo’s scale, and forgets it when the photo reads none', () => {
    const id = readId<AssetId>('raw-1');
    expect(kelvinScaleFor({ id })).toBeNull();
    rememberKelvinScale(id, fittedReadout(SCALE));
    expect(kelvinScaleFor({ id })?.asShotKelvin).toBe(5200);
    rememberKelvinScale(id, null);
    expect(kelvinScaleFor({ id })).toBeNull();
  });
});
