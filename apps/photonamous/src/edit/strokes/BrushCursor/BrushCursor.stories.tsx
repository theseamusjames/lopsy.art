import type { Meta, StoryObj } from '@storybook/react-vite';
import { useRef } from 'react';
import { BrushCursor } from './BrushCursor';
import styles from './BrushCursor.stories.module.css';

const meta: Meta<typeof BrushCursor> = {
  component: BrushCursor,
};

export default meta;
type Story = StoryObj<typeof BrushCursor>;

/** Over a picture with a bright half and a dark half: move the pointer over it. */
function OverPicture({ radius, feather, isPreview = false }: { readonly radius: number; readonly feather: number; readonly isPreview?: boolean }) {
  const areaRef = useRef<HTMLDivElement>(null);
  const paintRef = useRef<HTMLDivElement>(null);
  return (
    <div ref={areaRef} className={styles.area}>
      <div ref={paintRef} className={styles.picture} />
      <BrushCursor areaRef={areaRef} paintRef={paintRef} radius={radius} feather={feather} previewAt={isPreview ? { x: 240, y: 160 } : null} />
    </div>
  );
}

export const FollowsThePointer: Story = {
  render: () => <OverPicture radius={40} feather={50} />,
};

export const HardEdged: Story = {
  render: () => <OverPicture radius={24} feather={0} />,
};

/** As while the Size or Feather slider is dragged: at the photo's middle. */
export const WhileSizing: Story = {
  render: () => <OverPicture radius={60} feather={30} isPreview />,
};

export const Tiny: Story = {
  render: () => <OverPicture radius={2} feather={50} isPreview />,
};
