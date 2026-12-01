import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { TargetedAdjustButton } from './TargetedAdjustButton';

const meta: Meta<typeof TargetedAdjustButton> = {
  component: TargetedAdjustButton,
};

export default meta;
type Story = StoryObj<typeof TargetedAdjustButton>;

const HINT = 'Press a colour in the photo and drag up or down to change it; the sliders do the same by keyboard.';

function Toggle() {
  const [isOn, setIsOn] = useState(false);
  return <TargetedAdjustButton section="Color by hue" hint={HINT} isOn={isOn} isDisabled={false} onToggle={() => setIsOn((v) => !v)} />;
}

/** Off; a click turns it on (blue) and off again. */
export const Off: Story = {
  render: () => <Toggle />,
};

export const On: Story = {
  args: { section: 'Curves', hint: HINT, isOn: true, isDisabled: false, onToggle: () => undefined },
};

export const Disabled: Story = {
  args: { section: 'Curves', hint: HINT, isOn: false, isDisabled: true, onToggle: () => undefined },
};
