import type { Meta, StoryObj } from '@storybook/react-vite';
import { PerspectiveAutoMenu } from './PerspectiveAutoMenu';

const meta: Meta<typeof PerspectiveAutoMenu> = {
  component: PerspectiveAutoMenu,
  args: { isDisabled: false, isBusy: false, onChoose: () => undefined },
  decorators: [
    (Story) => (
      <div style={{ display: 'flex', justifyContent: 'flex-end', width: 300, minHeight: 260, padding: 16 }}>
        <Story />
      </div>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof PerspectiveAutoMenu>;

/** Closed; press it (or ArrowDown on it) for the three choices. */
export const Default: Story = {};

/** While the engine looks for lines. */
export const Finding: Story = { args: { isBusy: true } };

/** Before the photo has loaded, or while Before or Crop is on. */
export const Disabled: Story = { args: { isDisabled: true } };
