import { describe, expect, it } from 'vitest';
import type { BrushPreset } from '../../types/brush';
import { presetSections } from './preset-groups';

const preset = (id: string, more: Partial<BrushPreset> = {}): BrushPreset => ({
  id, name: id, tip: null, size: 10, hardness: 100, spacing: 1, scatter: 0, angle: 0, opacity: 100, flow: 100, isCustom: false, ...more,
});

const PRESETS = [
  preset('round'),
  preset('mine', { isCustom: true }),
  preset('pencil', { medium: 'pencil' }),
  preset('oil', { medium: 'oil' }),
  preset('chalk', { medium: 'chalk' }),
  preset('square'),
];

const idsIn = (choice: Parameters<typeof presetSections>[1]) =>
  presetSections(PRESETS, choice).map((s) => [s.id, s.presets.map((p) => p.id)]);

describe('presetSections', () => {
  it('puts every preset in one group, in the presets\' own order, without empty groups', () => {
    expect(idsIn('all')).toEqual([
      ['basic', ['round', 'square']],
      ['drawing', ['pencil', 'chalk']],
      ['paint', ['oil']],
      ['yours', ['mine']],
    ]);
  });

  it('shows one group alone', () => {
    expect(idsIn('drawing')).toEqual([['drawing', ['pencil', 'chalk']]]);
    expect(idsIn('ink')).toEqual([]);
  });
});
