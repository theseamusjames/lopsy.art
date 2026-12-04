import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { DEFAULT_RECIPE } from '@lopsy/photos-core/library/recipe';
import { applyChanges, GROUPS, numberAt, type ControlDef } from '../edit-controls';
import { ControlSlider } from './ControlSlider';

const meta: Meta<typeof ControlSlider> = {
  component: ControlSlider,
};

export default meta;
type Story = StoryObj<typeof ControlSlider>;

function Demo({ control }: { readonly control: ControlDef }) {
  const [recipe, setRecipe] = useState(DEFAULT_RECIPE);
  const set = (c: ControlDef, v: number) => setRecipe((r) => applyChanges(r, { [c.path]: v }));
  return (
    <div style={{ width: 280 }}>
      <ControlSlider control={control} value={numberAt(recipe, control.path, null)} facts={null} disabled={false} onChange={set} onCommit={set} />
    </div>
  );
}

const first = GROUPS[0]?.controls[0];

/** The first control of the first group, its range, default and unit from the edit table. */
export const FromTheTable: Story = { render: () => (first ? <Demo control={first} /> : <p>No controls</p>) };
