import type { BrushMedium, BrushPreset } from '../../types/brush';

export type PresetGroup = 'basic' | 'drawing' | 'ink' | 'paint' | 'yours';
export type PresetGroupChoice = 'all' | PresetGroup;

/** In the order the Brushes dialog has them. */
export const PRESET_GROUPS: ReadonlyArray<{ readonly id: PresetGroup; readonly label: string }> = [
  { id: 'basic', label: 'Basic' },
  { id: 'drawing', label: 'Drawing' },
  { id: 'ink', label: 'Ink' },
  { id: 'paint', label: 'Paint' },
  { id: 'yours', label: 'Yours' },
];

const GROUP_OF_MEDIUM: Record<BrushMedium, PresetGroup> = {
  pencil: 'drawing',
  charcoal: 'drawing',
  chalk: 'drawing',
  pastel: 'drawing',
  pen: 'ink',
  marker: 'ink',
  watercolor: 'paint',
  gouache: 'paint',
  acrylic: 'paint',
  oil: 'paint',
};

export function groupOfPreset(preset: Pick<BrushPreset, 'isCustom' | 'medium'>): PresetGroup {
  if (preset.isCustom) return 'yours';
  return preset.medium === undefined ? 'basic' : GROUP_OF_MEDIUM[preset.medium];
}

export interface PresetSection {
  readonly id: PresetGroup;
  readonly label: string;
  readonly presets: readonly BrushPreset[];
}

/** What a choice of group shows, each in the order the presets have; groups with nothing in them are left out. */
export function presetSections(presets: readonly BrushPreset[], choice: PresetGroupChoice): PresetSection[] {
  return PRESET_GROUPS
    .filter(({ id }) => choice === 'all' || choice === id)
    .map((group) => ({ ...group, presets: presets.filter((p) => groupOfPreset(p) === group.id) }))
    .filter((section) => section.presets.length > 0);
}
