import type { Meta, StoryObj } from '@storybook/react-vite';
import { Sun } from 'lucide-react';
import { PanelBand } from './PanelBand';

const meta: Meta<typeof PanelBand> = {
  component: PanelBand,
  args: { id: 'band', icon: <Sun size={12} />, title: 'Light', inUse: 0 },
  decorators: [
    (Story) => (
      <div style={{ width: 300 }}>
        <Story />
      </div>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof PanelBand>;

/** A group with nothing in use: its name alone. */
export const NothingInUse: Story = {};

/** Two of its tools in use. */
export const InUse: Story = { args: { inUse: 2 } };
