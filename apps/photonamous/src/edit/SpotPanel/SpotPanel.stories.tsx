import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState, type CSSProperties } from 'react';
import { DEFAULT_RECIPE, removeSpot, spotValues, type Recipe, type SpotFields } from '@lopsy/photos-core/library/recipe';
import type { Json } from '@lopsy/photos-core/library/types';
import type { AreaFrame } from '../../engine/areas';
import { applyChanges } from '../edit-controls';
import { DEFAULT_SPOT_SETTINGS, type SpotToolSettings } from '../spot-edit';
import { SpotPanel } from './SpotPanel';

const meta: Meta<typeof SpotPanel> = {
  component: SpotPanel,
};

export default meta;
type Story = StoryObj<typeof SpotPanel>;

const FRAME: AreaFrame = { framing: { rotate: 0, flipH: false }, angle: 0, sourceWidth: 1200, sourceHeight: 800, cropX: 0, cropY: 0 };
const COLUMN: CSSProperties = { width: 280, height: 640, display: 'flex', flexDirection: 'column', background: 'var(--color-bg-primary)' };

function withSpots(): Recipe {
  const dust: SpotFields = { mode: 'heal', shape: { kind: 'circle', cx: 0.3, cy: 0.2, r: 0.01 }, dx: 0.04, dy: 0.01, feather: 40, opacity: 100 };
  const sign: SpotFields = { mode: 'clone', shape: { kind: 'circle', cx: 0.7, cy: 0.6, r: 0.03 }, dx: -0.08, dy: 0, feather: 10, opacity: 100 };
  const wire: SpotFields = { mode: 'heal', shape: { kind: 'brush', p: [2000, 3000, 8000, 3600, 14000, 4000], r: 0.006 }, dx: 0, dy: 0.04, feather: 50, opacity: 90 };
  return applyChanges(DEFAULT_RECIPE, { ...spotValues('s1', dust), ...spotValues('s2', sign), ...spotValues('s3', wire) });
}

/** The panel as the Edit view holds it: the recipe, the selection, the tool's settings and the eye in state. */
function Panel({ start, selected = null }: { readonly start: Recipe; readonly selected?: string | null }) {
  const [recipe, setRecipe] = useState(start);
  const [selectedId, setSelectedId] = useState<string | null>(selected);
  const [settings, setSettings] = useState<SpotToolSettings>(DEFAULT_SPOT_SETTINGS);
  const [isHidden, setIsHidden] = useState(false);
  const apply = (changes: Record<string, Json>) => setRecipe((r) => applyChanges(r, changes));
  return (
    <div style={COLUMN}>
      <SpotPanel
        recipe={recipe}
        selectedId={selectedId}
        isDisabled={false}
        placeFrame={{ frame: FRAME, doc: { width: 1200, height: 800 } }}
        settings={settings}
        onSettingsChange={(next) => setSettings(next)}
        hide={{ isHidden, isDisabled: false, onToggle: () => setIsHidden(!isHidden) }}
        onSelect={setSelectedId}
        onDraft={(id, spot) => apply(spotValues(id, spot))}
        onCommit={(id, spot) => apply(spotValues(id, spot))}
        onDelete={(id) => {
          apply(removeSpot(id));
          setSelectedId(null);
        }}
        onDeleteAll={() => setRecipe(DEFAULT_RECIPE)}
      />
    </div>
  );
}

/** No spot yet: the tool's settings for the next one. */
export const Empty: Story = {
  render: () => <Panel start={DEFAULT_RECIPE} />,
};

/** Three spots, none selected. */
export const WithSpots: Story = {
  render: () => <Panel start={withSpots()} />,
};

/** The second spot selected: its own settings, its place and its source's, and Delete. */
export const Selected: Story = {
  render: () => <Panel start={withSpots()} selected="s2" />,
};
