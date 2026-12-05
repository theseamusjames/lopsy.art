import type { Meta, StoryObj } from '@storybook/react-vite';
import { HistoryMenu } from './HistoryMenu';

const meta: Meta<typeof HistoryMenu> = {
  component: HistoryMenu,
  args: { canRevert: true, canReset: true, isDisabled: false, onRevertToOriginal: () => undefined, onResetHistory: () => undefined },
};

export default meta;
type Story = StoryObj<typeof HistoryMenu>;

export const Default: Story = {};

/** After Reset to current values: the edit is not the original, and History is empty. */
export const HistoryEmpty: Story = { args: { canReset: false } };

/** A photo with no edits: both items say there is nothing to do. */
export const NothingToDo: Story = { args: { canRevert: false, canReset: false } };

/** While the photo loads, or Crop or Before is on. */
export const Disabled: Story = { args: { isDisabled: true } };
