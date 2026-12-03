import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState, type CSSProperties } from 'react';
import { DEFAULT_RECIPE, liveSpots, spotValues, type Recipe, type SpotFields } from '@lopsy/photos-core/library/recipe';
import type { AreaFrame } from '../../engine/areas';
import { applyChanges } from '../edit-controls';
import { SpotHandles } from './SpotHandles';

const meta: Meta<typeof SpotHandles> = {
  component: SpotHandles,
};

export default meta;
type Story = StoryObj<typeof SpotHandles>;

const FRAME: AreaFrame = { framing: { rotate: 0, flipH: false }, angle: 0, sourceWidth: 1200, sourceHeight: 800, cropX: 0, cropY: 0 };
const BOX = { left: 20, top: 20, width: 600, height: 400 };
const STAGE: CSSProperties = { position: 'relative', width: 640, height: 440, background: 'linear-gradient(135deg, #6a7f8f, #c9b48f)' };

function start(): Recipe {
  const dust: SpotFields = { mode: 'heal', shape: { kind: 'circle', cx: 0.3, cy: 0.3, r: 0.02 }, dx: 0.06, dy: 0.02, feather: 40, opacity: 100 };
  const wire: SpotFields = { mode: 'heal', shape: { kind: 'brush', p: [4000, 12000, 9000, 13000, 14000, 13500], r: 0.01 }, dx: 0, dy: 0.08, feather: 50, opacity: 100 };
  return applyChanges(DEFAULT_RECIPE, { ...spotValues('s1', dust), ...spotValues('s2', wire) });
}

/** Two spots over a picture; drag either end of one to move it. */
function Stage() {
  const [recipe, setRecipe] = useState(start);
  const [selectedId, setSelectedId] = useState<string | null>('s1');
  return (
    <div style={STAGE}>
      <SpotHandles
        spots={liveSpots(recipe)}
        selectedId={selectedId}
        frame={FRAME}
        geometry={{ box: BOX, doc: { width: 1200, height: (1200 * BOX.height) / BOX.width } }}
        painted={null}
        onSelect={setSelectedId}
        onDraft={(id, spot) => setRecipe((r) => applyChanges(r, spotValues(id, spot)))}
        onCommit={(id, spot) => setRecipe((r) => applyChanges(r, spotValues(id, spot)))}
        onCancel={() => setRecipe(start)}
      />
    </div>
  );
}

export const Spots: Story = {
  render: () => <Stage />,
};
