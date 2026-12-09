import type { Meta, StoryObj } from '@storybook/react-vite';
import { PlaygroundWelcome } from './PlaygroundWelcome';

const meta: Meta<typeof PlaygroundWelcome> = {
  component: PlaygroundWelcome,
  args: { onClose: () => undefined },
};

export default meta;
type Story = StoryObj<typeof PlaygroundWelcome>;

export const FirstVisit: Story = {};
