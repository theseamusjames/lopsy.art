import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import type { AspectId, CustomRatio } from '../../engine/crop';
import { CropAspect } from './CropAspect';

const meta: Meta<typeof CropAspect> = {
  component: CropAspect,
};

export default meta;
type Story = StoryObj<typeof CropAspect>;

/** As the crop's options hold it: turning a Custom ratio swaps its sides, and a typed one sets which way up it is. */
function Controlled({ initial, portrait = false, ratio = null }: { readonly initial: AspectId; readonly portrait?: boolean; readonly ratio?: CustomRatio | null }) {
  const [aspect, setAspect] = useState(initial);
  const [isPortrait, setIsPortrait] = useState(portrait);
  const [custom, setCustom] = useState<CustomRatio | null>(ratio);
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, maxWidth: 360 }}>
      <CropAspect
        aspect={aspect}
        isPortrait={isPortrait}
        custom={custom}
        onAspect={(id) => {
          setAspect(id);
          if (id === 'custom' && !custom) setCustom({ width: 3, height: 2 });
        }}
        onTurn={() => {
          setIsPortrait(!isPortrait);
          if (aspect === 'custom' && custom) setCustom({ width: custom.height, height: custom.width });
        }}
        onCustom={(next) => {
          setCustom(next);
          if (next.width !== next.height) setIsPortrait(next.width < next.height);
        }}
      />
    </div>
  );
}

export const Original: Story = {
  render: () => <Controlled initial="original" />,
};

export const Free: Story = {
  render: () => <Controlled initial="free" />,
};

export const PrintPortrait: Story = {
  render: () => <Controlled initial="5:7" portrait />,
};

export const Custom: Story = {
  render: () => <Controlled initial="custom" ratio={{ width: 7, height: 3 }} />,
};

export const CustomPortrait: Story = {
  render: () => <Controlled initial="custom" portrait ratio={{ width: 8.5, height: 14 }} />,
};
