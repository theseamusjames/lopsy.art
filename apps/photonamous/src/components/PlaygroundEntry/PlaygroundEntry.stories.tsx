import type { Meta, StoryObj } from '@storybook/react-vite';
import { PlaygroundEntry } from './PlaygroundEntry';

const meta: Meta<typeof PlaygroundEntry> = {
  component: PlaygroundEntry,
  args: { onRetry: () => undefined, onTakeOver: () => undefined },
};

export default meta;
type Story = StoryObj<typeof PlaygroundEntry>;

export const Opening: Story = { args: { state: { kind: 'opening' } } };

export const OpenInAnotherTab: Story = { args: { state: { kind: 'busy' } } };

export const CouldNotOpen: Story = {
  args: { state: { kind: 'error', message: 'The playground’s photos could not be reached. Check the connection and try again.' } },
};

export const NotSetUp: Story = { args: { state: { kind: 'none' } } };
