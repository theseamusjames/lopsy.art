import type { Meta, StoryObj } from '@storybook/react-vite';
import { withFakeLibrary } from '../../stories/fake-library';
import { GroupChoices } from './GroupChoices';

const meta: Meta<typeof GroupChoices> = {
  component: GroupChoices,
  decorators: [withFakeLibrary, (Story) => <div style={{ width: 300 }}><Story /></div>],
  args: { variant: 'radios' },
};

export default meta;
type Story = StoryObj<typeof GroupChoices>;

export const AsRadios: Story = {};
