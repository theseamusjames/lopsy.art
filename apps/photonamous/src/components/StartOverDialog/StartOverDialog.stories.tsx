import type { Meta, StoryObj } from '@storybook/react-vite';
import { StartOverDialog } from './StartOverDialog';

const meta: Meta<typeof StartOverDialog> = {
  component: StartOverDialog,
  args: { onClose: () => undefined, onStartOver: () => Promise.resolve() },
};

export default meta;
type Story = StoryObj<typeof StartOverDialog>;

export const Confirm: Story = {};
