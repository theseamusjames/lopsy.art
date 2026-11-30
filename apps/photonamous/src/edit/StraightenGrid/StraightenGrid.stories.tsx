import type { Meta, StoryObj } from '@storybook/react-vite';
import { StraightenGrid, type StraightenGridProps } from './StraightenGrid';

const meta: Meta<typeof StraightenGrid> = {
  component: StraightenGrid,
};

export default meta;
type Story = StoryObj<typeof StraightenGrid>;

/** A stage with a stand-in photo, light at the top and dark at the bottom, and the grid over it. */
function OnStage(props: StraightenGridProps) {
  return (
    <div style={{ position: 'relative', width: props.left * 2 + props.width, height: props.top * 2 + props.height, overflow: 'hidden', background: 'var(--color-bg-canvas)' }}>
      <div
        style={{
          position: 'absolute',
          left: props.left,
          top: props.top,
          width: props.width,
          height: props.height,
          background: 'linear-gradient(to bottom, #f4efe6 0%, #c9b79c 40%, #3a4a5a 60%, #0e1216 100%)',
        }}
      />
      <StraightenGrid {...props} />
    </div>
  );
}

export const Landscape: Story = {
  render: () => <OnStage left={24} top={24} width={600} height={400} />,
};

export const Portrait: Story = {
  render: () => <OnStage left={24} top={24} width={320} height={480} />,
};
