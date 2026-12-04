import type { Meta, StoryObj } from '@storybook/react-vite';
import { AsciiFillDialog } from './AsciiFillDialog';
import { DEFAULT_ASCII_FILL_SETTINGS } from '../../filters/ascii-fill';

const meta: Meta<typeof AsciiFillDialog> = {
  component: AsciiFillDialog,
  parameters: { layout: 'fullscreen' },
};

export default meta;
type Story = StoryObj<typeof AsciiFillDialog>;

export const Default: Story = {
  args: {
    initial: DEFAULT_ASCII_FILL_SETTINGS,
    onApply: (settings) => console.log('apply', settings),
    onCancel: () => console.log('cancel'),
    onPreviewChange: (settings) => {
      console.log('preview', settings);
      return Promise.resolve(null);
    },
  },
};

export const RepeatingAString: Story = {
  args: {
    ...Default.args,
    initial: { ...DEFAULT_ASCII_FILL_SETTINGS, characters: 'LOPSY ', order: 'repeat', traceEdges: true },
  },
};

export const WithNothingToShow: Story = {
  args: {
    ...Default.args,
    onPreviewChange: () => Promise.resolve('That area is too small for a character at this size: lower Size.'),
  },
};
