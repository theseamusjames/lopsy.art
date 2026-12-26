import { beforeEach, describe, expect, it } from 'vitest';
import type { BrushTipData } from '../../types/brush';
import { useToolSettingsStore } from '../../app/tool-settings-store';
import { BUILTIN_PRESETS } from './builtin-presets';
import { presetsFromJson, presetsToJson } from './preset-io';

const tip: BrushTipData = { width: 2, height: 2, data: new Uint8ClampedArray([255, 0, 0, 255]) };

describe('choosing a built-in preset', () => {
  const store = () => useToolSettingsStore.getState();
  const initial = store();
  beforeEach(() => useToolSettingsStore.setState(initial, true));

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
