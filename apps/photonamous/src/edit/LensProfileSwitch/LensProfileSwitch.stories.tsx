import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import type { LensCorrects } from '../../engine/lens';
import { LensProfileSwitch } from './LensProfileSwitch';

const meta: Meta<typeof LensProfileSwitch> = {
  component: LensProfileSwitch,
};

export default meta;
type Story = StoryObj<typeof LensProfileSwitch>;

function Controlled({ corrects, isDisabled = false }: { readonly corrects: LensCorrects | null | undefined; readonly isDisabled?: boolean }) {
  const [isOn, setIsOn] = useState(true);
  return (
    <div style={{ width: 280 }}>
      <LensProfileSwitch isOn={isOn} corrects={corrects} isDisabled={isDisabled} onChange={setIsOn} />
    </div>
  );
}

/** A camera's DNG that corrects its distortion and colour fringes. */
export const WithLensData: Story = {
  render: () => <Controlled corrects={{ distortion: true, fringes: true, falloff: false }} />,
};

export const CorrectsEverything: Story = {
  render: () => <Controlled corrects={{ distortion: true, fringes: true, falloff: true }} />,
};

/** A JPEG, or a RAW without lens data: off, unavailable, and why. */
export const NoLensData: Story = {
  render: () => <Controlled corrects={null} />,
};

/** While the photo loads: the recipe's value, no line yet. */
export const Loading: Story = {
  render: () => <Controlled corrects={undefined} isDisabled />,
};
