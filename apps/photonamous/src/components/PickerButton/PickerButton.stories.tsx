import type { Meta, StoryObj } from '@storybook/react-vite';
import { ArrowDown } from 'lucide-react';
import { PickerButton } from './PickerButton';

const meta: Meta<typeof PickerButton> = {
  component: PickerButton,
  args: { isOpen: false },
};

export default meta;
type Story = StoryObj<typeof PickerButton>;

export const FilterNone: Story = { args: { name: 'Filter', isFixedWidth: true, 'aria-label': 'Filter' } };

export const FilterLongValue: Story = {
  args: { value: 'XF16-55mmF2.8 R LM WR II', isFixedWidth: true, 'aria-label': 'Filter: Lens, XF16-55mmF2.8 R LM WR II' },
};

export const GroupOff: Story = { args: { name: 'Group' } };

export const GroupMonth: Story = { args: { name: 'Group', value: 'Month' } };

export const OrderOpen: Story = {
  args: { name: 'Order', value: 'Date', end: <ArrowDown size={12} strokeWidth={2.5} />, spokenEnd: ', Newest first', isOpen: true },
};
