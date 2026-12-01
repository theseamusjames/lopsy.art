import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { FringePickButton } from './FringePickButton';

const meta: Meta<typeof FringePickButton> = {
  component: FringePickButton,
};

export default meta;
type Story = StoryObj<typeof FringePickButton>;

function Controlled({ isDisabled = false }: { readonly isDisabled?: boolean }) {
  const [isPicking, setIsPicking] = useState(false);
  return (
    <div>
      <FringePickButton isPicking={isPicking} isDisabled={isDisabled} onToggle={() => setIsPicking(!isPicking)} />
      <p>{isPicking ? 'Picking: a click on the photo would set a hue' : 'Not picking'}</p>
    </div>
  );
}

export const Off: Story = {
  render: () => <Controlled />,
};

export const Disabled: Story = {
  render: () => <Controlled isDisabled />,
};
