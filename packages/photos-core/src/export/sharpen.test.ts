import { describe, expect, it } from 'vitest';
import { DEFAULT_SHARPEN, exportSharpenFromJson, SHARPEN_AMOUNTS, SHARPEN_FOR, sharpenValues } from './sharpen';

describe('output sharpening', () => {
  it('turns each choice into the engine’s numbers', () => {
    const table = SHARPEN_FOR.map((f) => SHARPEN_AMOUNTS.map((a) => sharpenValues({ for: f, amount: a })));
    expect(table).toEqual([
      [
        { amount: 0.35, sigma: 0.6, limit: 0.12 },
        { amount: 0.6, sigma: 0.6, limit: 0.12 },
        { amount: 0.9, sigma: 0.6, limit: 0.12 },
      ],
      [
        { amount: 0.8, sigma: 1.2, limit: 0.12 },
        { amount: 1.2, sigma: 1.2, limit: 0.12 },
        { amount: 1.7, sigma: 1.2, limit: 0.12 },
      ],
      [
        { amount: 0.6, sigma: 0.9, limit: 0.12 },
        { amount: 0.9, sigma: 0.9, limit: 0.12 },
        { amount: 1.3, sigma: 0.9, limit: 0.12 },
      ],
    ]);
  });

  it('stays inside what the engine takes (amount 0..4, sigma 0.3..2, limit > 0)', () => {
    for (const f of SHARPEN_FOR) {
      for (const a of SHARPEN_AMOUNTS) {
        const v = sharpenValues({ for: f, amount: a });
        expect(v.amount).toBeGreaterThan(0);
        expect(v.amount).toBeLessThanOrEqual(4);
        expect(v.sigma).toBeGreaterThanOrEqual(0.3);
        expect(v.sigma).toBeLessThanOrEqual(2);
        expect(v.limit).toBeGreaterThan(0);
      }
    }
  });

  it('defaults to screen, standard', () => {
    expect(DEFAULT_SHARPEN).toEqual({ for: 'screen', amount: 'standard' });
  });

  it('is read back from storage, and is off for anything it does not know', () => {
    expect(exportSharpenFromJson(JSON.parse(JSON.stringify({ for: 'matte', amount: 'high' })))).toEqual({ for: 'matte', amount: 'high' });
    for (const hostile of [undefined, null, 'screen', 3, [], {}, { for: 'screen' }, { for: 'canvas', amount: 'low' }, { for: 'screen', amount: 'max' }, { for: '__proto__', amount: 'low' }]) {
      expect(exportSharpenFromJson(hostile)).toBeUndefined();
    }
    expect(exportSharpenFromJson({ for: 'glossy', amount: 'low', extra: 1 })).toEqual({ for: 'glossy', amount: 'low' });
  });
});
