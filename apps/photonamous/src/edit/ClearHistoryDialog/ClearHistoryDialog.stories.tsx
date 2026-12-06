import type { Meta, StoryObj } from '@storybook/react-vite';
import { ClearHistoryDialog } from './ClearHistoryDialog';

const meta: Meta<typeof ClearHistoryDialog> = {
  component: ClearHistoryDialog,
};

export default meta;
type Story = StoryObj<typeof ClearHistoryDialog>;

export const RevertToOriginal: Story = {
  render: () => <ClearHistoryDialog action="revert" onConfirm={() => undefined} onClose={() => undefined} />,
};

export const ResetToCurrentValues: Story = {
  render: () => <ClearHistoryDialog action="reset" onConfirm={() => undefined} onClose={() => undefined} />,
};
