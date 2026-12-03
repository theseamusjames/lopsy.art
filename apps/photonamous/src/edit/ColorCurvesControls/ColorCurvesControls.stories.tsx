import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { DEFAULT_RECIPE, type Recipe } from '@lopsy/photos-core/library/recipe';
import type { RecipeValues } from '@lopsy/photos-core/library/recipe';
import { applyChanges } from '../edit-controls';
import { ColorCurvesControls } from './ColorCurvesControls';

const meta: Meta<typeof ColorCurvesControls> = {
  component: ColorCurvesControls,
};

export default meta;
type Story = StoryObj<typeof ColorCurvesControls>;

function Demo({ start }: { start: Recipe }) {
  const [recipe, setRecipe] = useState(start);
  const apply = (changes: RecipeValues) => setRecipe((r) => applyChanges(r, changes));
  return (
    <div style={{ width: 280 }}>
      <ColorCurvesControls
        curves={recipe.colorCurves}
        pathOf={(curve) => `colorCurves.${curve}`}
        historyLabel={(curve) => `Color curves: ${curve}`}
        isDisabled={false}
        onDraft={apply}
        onCommit={apply}
        onCancel={() => {}}
      />
    </div>
  );
}

/** Every curve flat: the first tab, with the six colours' points on the middle line. */
export const Neutral: Story = {
  render: () => <Demo start={DEFAULT_RECIPE} />,
};

/** Saturation by hue bent: its tab carries a dot. */
export const OneBent: Story = {
  render: () => (
    <Demo
      start={applyChanges(DEFAULT_RECIPE, {
        'colorCurves.saturationByHue': [
          { x: 0.3, y: 0.5 },
          { x: 0.39, y: 0.2 },
          { x: 0.5, y: 0.5 },
        ],
      })}
    />
  ),
};
