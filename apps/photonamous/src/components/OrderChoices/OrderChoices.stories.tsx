import type { Meta, StoryObj } from '@storybook/react-vite';
import { withFakeLibrary } from '../../stories/fake-library';
import { OrderChoices } from './OrderChoices';

const meta: Meta<typeof OrderChoices> = {
  component: OrderChoices,
  decorators: [withFakeLibrary, (Story) => <div style={{ width: 340 }}><Story /></div>],
  args: { variant: 'radios' },
};

export default meta;
type Story = StoryObj<typeof OrderChoices>;

export const AsRadios: Story = {};
