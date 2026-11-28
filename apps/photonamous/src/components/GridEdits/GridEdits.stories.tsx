import type { Meta, StoryObj } from '@storybook/react-vite';
import { withFakeLibrary } from '../../stories/fake-library';
import { GridEdits } from './GridEdits';

const meta: Meta<typeof GridEdits> = {
  component: GridEdits,
  decorators: [withFakeLibrary],
  args: { orderedIds: [] },
};

export default meta;
type Story = StoryObj<typeof GridEdits>;

/** In the gallery's toolbar. */
export const Default: Story = {};

/** A phone's bar above the size bar: the four share its width. */
export const Foot: Story = {
  args: { placement: 'foot' },
  decorators: [(Story) => <div style={{ width: 390 }}>{Story()}</div>],
};
