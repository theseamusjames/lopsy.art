import type { Meta, StoryObj } from '@storybook/react-vite';
import type { DrawnGuide } from '../perspective-guides';
import { PerspectiveGuides } from './PerspectiveGuides';

const meta: Meta<typeof PerspectiveGuides> = {
  component: PerspectiveGuides,
};

export default meta;
type Story = StoryObj<typeof PerspectiveGuides>;

const BOX = { left: 24, top: 24, width: 600, height: 400 };
const DOC = { width: 1200, height: 800 };

/** A stage with a stand-in photo, light at the top and dark at the bottom, and the guides over it. Draw on it. */
function OnStage({ initialGuides = [], refusal = null }: { initialGuides?: readonly DrawnGuide[]; refusal?: string | null }) {
  return (
    <div style={{ position: 'relative', width: BOX.left * 2 + BOX.width, height: BOX.top * 2 + BOX.height, overflow: 'hidden', background: 'var(--color-bg-canvas)' }}>
      <div
        style={{
          position: 'absolute',
          left: BOX.left,
          top: BOX.top,
          width: BOX.width,
          height: BOX.height,
          background: 'linear-gradient(to bottom, #f4efe6 0%, #c9b79c 40%, #3a4a5a 60%, #0e1216 100%)',
        }}
      />
      <PerspectiveGuides
        box={BOX}
        docSize={DOC}
        geometryKey="story"
        initialGuides={initialGuides}
        onApply={async () => refusal}
        onCancel={() => undefined}
      />
    </div>
  );
}

export const Empty: Story = {
  render: () => <OnStage />,
};

/** Two upright lines on the light part and the dark, and one level: Apply would leave the level one out. */
export const ThreeLines: Story = {
  render: () => (
    <OnStage
      initialGuides={[
        { a: { x: 260, y: 120 }, b: { x: 300, y: 700 }, kind: 'vertical' },
        { a: { x: 940, y: 110 }, b: { x: 900, y: 720 }, kind: 'vertical' },
        { a: { x: 150, y: 520 }, b: { x: 1050, y: 540 }, kind: 'horizontal' },
      ]}
    />
  ),
};

/** Two upright lines along one line: Apply says why it does nothing. */
export const Refused: Story = {
  render: () => (
    <OnStage
      refusal="Those lines do not give a correction: the two upright lines lie along one line."
      initialGuides={[
        { a: { x: 600, y: 100 }, b: { x: 600, y: 350 }, kind: 'vertical' },
        { a: { x: 600, y: 420 }, b: { x: 600, y: 700 }, kind: 'vertical' },
      ]}
    />
  ),
};
