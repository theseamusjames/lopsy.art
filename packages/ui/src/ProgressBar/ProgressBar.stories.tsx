import type { Meta, StoryObj } from '@storybook/react-vite';
import { ProgressBar } from './ProgressBar';

const meta: Meta<typeof ProgressBar> = {
  component: ProgressBar,
  args: { label: 'Loading', fraction: 0.4 },
  decorators: [(Story) => <div style={{ width: 240 }}><Story /></div>],
};

export default meta;
type Story = StoryObj<typeof ProgressBar>;

export const Determinate: Story = {};

/** How far is not known: a short fill slides across (it pulses under reduced motion). */
export const Indeterminate: Story = {
  args: { fraction: null },
};

export const Done: Story = {
  args: { fraction: 1 },
};
