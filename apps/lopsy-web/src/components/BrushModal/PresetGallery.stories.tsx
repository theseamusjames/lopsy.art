import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { BUILTIN_PRESETS } from '../../tools/brush/builtin-presets';
import type { PresetGroupChoice } from '../../tools/brush/preset-groups';
import type { BrushPreset } from '../../types/brush';
import { PresetGallery } from './PresetGallery';

const meta: Meta<typeof PresetGallery> = {
  component: PresetGallery,
};

export default meta;
type Story = StoryObj<typeof PresetGallery>;

/** With no pictures of their own, these show the strokes worked out in the browser. */
const CUSTOM: BrushPreset[] = BUILTIN_PRESETS.slice(0, 5).map((p) => ({
  ...p, id: `custom-${p.id}`, name: `My ${p.name}, with a Name Too Long for Its Tile`, isCustom: true,
}));

function Demo({ presets, opensAt }: { readonly presets: readonly BrushPreset[]; readonly opensAt: PresetGroupChoice }) {
  const [group, setGroup] = useState(opensAt);
  const [active, setActive] = useState<string | null>(presets[0]?.id ?? null);
  return (
    <div style={{ display: 'flex', width: 496, height: 340 }}>
      <PresetGallery presets={presets} activePresetId={active} group={group} onGroupChange={setGroup} onChoose={setActive} />
    </div>
  );
}

export const All: Story = { render: () => <Demo presets={[...BUILTIN_PRESETS, ...CUSTOM]} opensAt="all" /> };
export const Yours: Story = { render: () => <Demo presets={CUSTOM} opensAt="yours" /> };
export const NoneOfYours: Story = { render: () => <Demo presets={BUILTIN_PRESETS} opensAt="yours" /> };
