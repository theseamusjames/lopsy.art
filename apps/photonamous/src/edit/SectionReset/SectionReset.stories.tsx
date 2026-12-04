import type { Meta, StoryObj } from '@storybook/react-vite';
import { SectionReset } from './SectionReset';

const meta: Meta<typeof SectionReset> = {
  component: SectionReset,
  args: { title: 'Light', isDisabled: false, onReset: () => undefined },
};

export default meta;
type Story = StoryObj<typeof SectionReset>;

/** Something to reset: named "Reset Light". */
export const Changed: Story = {};

/** Nothing to reset. */
export const AtDefaults: Story = { args: { isDisabled: true } };

/** A Reset that does something else, named for it. */
export const OtherWords: Story = { args: { title: 'Spot removal', label: 'Delete every spot fix' } };
