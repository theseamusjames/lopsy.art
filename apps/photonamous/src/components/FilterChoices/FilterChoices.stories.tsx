import type { Meta, StoryObj } from '@storybook/react-vite';
import { withFakeLibrary } from '../../stories/fake-library';
import { FilterChoices } from './FilterChoices';

const meta: Meta<typeof FilterChoices> = {
  component: FilterChoices,
  decorators: [withFakeLibrary, (Story) => <div style={{ width: 300 }}><Story /></div>],
  args: { kind: 'rating' },
};

export default meta;
type Story = StoryObj<typeof FilterChoices>;

export const Rating: Story = {};

export const Labels: Story = { args: { kind: 'label' } };

export const Cameras: Story = { args: { kind: 'camera' } };

export const LensesOnAPhone: Story = { args: { kind: 'lens', size: 'touch' } };
