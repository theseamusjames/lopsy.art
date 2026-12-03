import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { DEFAULT_RECIPE, type Recipe } from '@lopsy/photos-core/library/recipe';
import type { RecipeValues } from '@lopsy/photos-core/library/recipe';
import { applyChanges } from '../edit-controls';
import { ColorCurvesGroup } from './ColorCurvesGroup';

const meta: Meta<typeof ColorCurvesGroup> = {
  component: ColorCurvesGroup,
};

export default meta;
type Story = StoryObj<typeof ColorCurvesGroup>;

function Demo({ start, isOpen: openAtFirst }: { start: Recipe; isOpen: boolean }) {
  const [recipe, setRecipe] = useState(start);
  const [isOpen, setIsOpen] = useState(openAtFirst);
  const apply = (changes: RecipeValues) => setRecipe((r) => applyChanges(r, changes));
  return (
    <div style={{ width: 300 }}>
      <ColorCurvesGroup recipe={recipe} isDisabled={false} isOpen={isOpen} onToggle={() => setIsOpen(!isOpen)} onDraft={apply} onCommit={apply} onCancel={() => {}} />
    </div>
  );
}

/** Open, every curve flat: Reset is off. */
export const Open: Story = {
  render: () => <Demo start={DEFAULT_RECIPE} isOpen />,
};

/** Folded with a curve bent: the heading's dot says the section is in use. */
export const FoldedInUse: Story = {
  render: () => <Demo start={applyChanges(DEFAULT_RECIPE, { 'colorCurves.hueByHue': [{ x: 0.39, y: 0.4 }, { x: 0.6, y: 0.5 }] })} isOpen={false} />,
};
