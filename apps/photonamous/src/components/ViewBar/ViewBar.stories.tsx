import type { Meta, StoryObj } from '@storybook/react-vite';
import { withFakeLibrary } from '../../stories/fake-library';
import { ViewBar } from './ViewBar';
import { useUi } from '../../app/store';
import { readId } from '@lopsy/photos-core/core/id';
import type { ItemId } from '../../library/items';

const IDS = ['a', 'b', 'c', 'd', 'e'].map((id) => readId<ItemId>(id));

const meta: Meta<typeof ViewBar> = {
  component: ViewBar,
  decorators: [
    // Story decorators run inside this one: each story starts ungrouped, Grouped sets its grouping.
    (Story) => {
      useUi.getState().setGroupBy('none');
      return <Story />;
    },
    withFakeLibrary,
  ],
  args: { orderedIds: IDS },
};

export default meta;
type Story = StoryObj<typeof ViewBar>;

/** Under the gallery: the size slider at the left, the views at the right, Grid on. */
export const UnderTheGallery: Story = {};

/** A gallery of one photo has nothing to put side by side. */
export const OnePhoto: Story = { args: { orderedIds: [readId('a')] } };

/** Grouped by month on a wide window: Groups as (Sections or Tabs) before the views. */
export const Grouped: Story = {
  decorators: [
    (Story) => {
      useUi.getState().setGroupBy('month');
      return <Story />;
    },
  ],
};
