import type { Meta, StoryObj } from '@storybook/react-vite';
import { SortArrow } from './SortArrow';

const meta: Meta<typeof SortArrow> = {
  component: SortArrow,
  args: { isDescending: true },
};

export default meta;
type Story = StoryObj<typeof SortArrow>;

export const Descending: Story = {};

export const Ascending: Story = { args: { isDescending: false } };
