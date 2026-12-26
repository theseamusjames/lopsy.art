import { beforeEach, describe, expect, it } from 'vitest';
import type { BrushPreset, BrushTipData } from '../../types/brush';
import { useToolSettingsStore } from '../../app/tool-settings-store';
import { BUILTIN_PRESETS, bitmapPreset, inBuiltinOrder } from './builtin-presets';
import { clampBrushJitterSetting } from './brush-jitter-settings';
import { clampBrushSetting } from './brush-settings';
import { presetsFromJson, presetsToJson } from './preset-io';

const tip: BrushTipData = { width: 2, height: 2, data: new Uint8ClampedArray([255, 0, 0, 255]) };

/** The pictures that are in the engine, each a preset. */
const ENGINE_TIPS = Object.keys(import.meta.glob('../../../../../engine/brushes/*.png', { query: '?url' }))
  .map((path) => path.replace(/^.*\/|\.png$/g, ''));
const bitmaps = ENGINE_TIPS.map((name) => bitmapPreset(name, name, tip));
const all = inBuiltinOrder([...BUILTIN_PRESETS, ...bitmaps]);

function dynamicsOf({ size, spacing, scatter, sizeJitter = 0, angleJitter = 0 }: BrushPreset): number[] {
  return [size, spacing, scatter, sizeJitter, angleJitter];
}

describe('the built-in presets', () => {
  it('are the line brushes, then the stamps, each with its own dynamics', () => {
    expect(all.map((p) => [p.id, ...dynamicsOf(p)])).toEqual([
      ['builtin-hard-round', 10, 1, 0, 0, 0],
      ['builtin-soft-round', 20, 1, 0, 0, 0],
      ['builtin-airbrush', 40, 1, 0, 0, 0],
      ['builtin-square', 20, 1, 0, 0, 0],
      ['builtin-bitmap-caligraphic-angle', 30, 1, 0, 0, 0],
      ['builtin-bitmap-caligraphic-rounded', 30, 1, 0, 0, 0],
      ['builtin-bitmap-calligraphic-split', 30, 1, 0, 0, 0],
      ['builtin-bitmap-star', 30, 89, 38, 79, 69],
      ['builtin-bitmap-triangle', 30, 130, 40, 60, 100],
      ['builtin-diamond', 26, 150, 35, 70, 0],
      ['builtin-bitmap-bubbles', 45, 110, 30, 60, 100],
      ['builtin-slash', 30, 35, 6, 30, 4],
      ['builtin-spray', 50, 15, 0, 0, 100],
    ]);
  });

  it('are in the range of their sliders', () => {
    for (const p of all) {
      for (const key of ['size', 'spacing', 'scatter', 'opacity'] as const) expect([p.id, key, clampBrushSetting(key, p[key])]).toEqual([p.id, key, p[key]]);
      expect(clampBrushJitterSetting('size', p.sizeJitter ?? 0)).toBe(p.sizeJitter ?? 0);
      expect(clampBrushJitterSetting('angle', p.angleJitter ?? 0)).toBe(p.angleJitter ?? 0);
    }
  });
});

describe('choosing a built-in preset', () => {
  const store = () => useToolSettingsStore.getState();
  const initial = store();
  beforeEach(() => useToolSettingsStore.setState(initial, true));

  it('finds the engine\'s tips in their places, before a brush someone made meanwhile', () => {
    store().addPreset({ ...BUILTIN_PRESETS[0]!, id: 'mine', isCustom: true });
    store().addPresets(bitmaps);
    expect(store().presets.map((p) => p.id)).toEqual([...all.map((p) => p.id), 'mine']);
  });

  it('turns a stamp\'s jitter on, and off again with a brush that has none', () => {
    store().addPresets(bitmaps);
    store().setActivePreset('builtin-bitmap-star');
    expect(store().settings.brushJitter).toEqual({ size: 79, hardness: 0, angle: 69, opacity: 0 });
    expect(store().settings.brush).toMatchObject({ size: 30, spacing: 89, scatter: 38 });
    for (const plain of all.filter((p) => !p.sizeJitter && !p.angleJitter)) {
      store().setActivePreset('builtin-bitmap-star');
      store().setActivePreset(plain.id);
      expect([plain.id, store().settings.brushJitter]).toEqual([plain.id, { size: 0, hardness: 0, angle: 0, opacity: 0 }]);
      expect(store().settings.brush.scatter).toBe(0);
    }
  });

  it('leaves the brush as it is for an id there is no preset of', () => {
    store().setActivePreset('builtin-soft-round');
    const { settings } = store();
    store().setActivePreset('builtin-leaf');
    expect(store().activePresetId).toBe('builtin-soft-round');
    expect(store().settings).toBe(settings);
  });
});

describe('a brushes file from when there were more built-ins', () => {
  it('brings its tips along, also that of a sub-brush named after one that is gone', () => {
    const sub = { tip, tipPresetId: 'builtin-crosshatch', sizeRatio: 0.5, hardness: 100, opacityRatio: 1, angleOffset: 0, sizeJitter: 0, angleJitter: 0, opacityJitter: 0 };
    const [back] = presetsFromJson(presetsToJson([{ ...BUILTIN_PRESETS[0]!, id: 'builtin-leaf', name: 'Leaf', tip, subBrushes: [sub] }]));
    expect(back).toMatchObject({ name: 'Leaf', isCustom: true, tip });
    expect(back!.id).not.toBe('builtin-leaf');
    expect(back!.subBrushes![0]!.tip).toEqual(tip);
  });
});
