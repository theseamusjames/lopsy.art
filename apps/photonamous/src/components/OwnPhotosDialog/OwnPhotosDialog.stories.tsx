import type { Meta, StoryObj } from '@storybook/react-vite';
import { OwnPhotosDialog } from './OwnPhotosDialog';

const meta: Meta<typeof OwnPhotosDialog> = {
  component: OwnPhotosDialog,
  args: { from: 'import', onClose: () => undefined, onConnect: () => undefined },
};

export default meta;
type Story = StoryObj<typeof OwnPhotosDialog>;

export const FromImport: Story = {};
