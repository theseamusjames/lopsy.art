import type { Meta, StoryObj } from '@storybook/react-vite';
import { HistoryMenu } from './HistoryMenu';

const meta: Meta<typeof HistoryMenu> = {
  component: HistoryMenu,
  args: { canRevert: true, canCompact: true, isDisabled: false, onRevertToOriginal: () => undefined, onCompactHistory: () => undefined },
};

export default meta;
type Story = StoryObj<typeof HistoryMenu>;

export const Default: Story = {};

/** After Reset to current values: every step left is in effect. */
export const EveryStepInEffect: Story = { args: { canCompact: false } };

/** A photo with no edits: both items say there is nothing to do. */
export const NothingToDo: Story = { args: { canRevert: false, canCompact: false } };

/** While the photo loads, or Crop or Before is on. */
export const Disabled: Story = { args: { isDisabled: true } };
