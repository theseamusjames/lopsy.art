import type { Meta, StoryObj } from '@storybook/react-vite';
import { PlaygroundPanel } from './PlaygroundPanel';

const meta: Meta<typeof PlaygroundPanel> = {
  component: PlaygroundPanel,
  args: { kept: true, onOwnPhotos: () => undefined, onStartOver: () => undefined },
};

export default meta;
type Story = StoryObj<typeof PlaygroundPanel>;

export const KeptInThisBrowser: Story = {};

export const ThisTabOnly: Story = { args: { kept: false } };
