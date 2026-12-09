import type { Meta, StoryObj } from '@storybook/react-vite';
import { PlaygroundLink } from './PlaygroundLink';

const meta: Meta<typeof PlaygroundLink> = {
  component: PlaygroundLink,
};

export default meta;
type Story = StoryObj<typeof PlaygroundLink>;

export const UnderTheGoogleButton: Story = {};
