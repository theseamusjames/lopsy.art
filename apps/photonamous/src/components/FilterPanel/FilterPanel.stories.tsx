import type { Meta, StoryObj } from '@storybook/react-vite';
import { useUi } from '../../app/store';
import { NO_FACETS } from '../../library/finding';
import { withFakeLibrary } from '../../stories/fake-library';
import { FilterPanel } from './FilterPanel';

const meta: Meta<typeof FilterPanel> = {
  component: FilterPanel,
  decorators: [withFakeLibrary],
};

export default meta;
type Story = StoryObj<typeof FilterPanel>;

export const NothingSet: Story = {
  render: () => {
    useUi.getState().setFacets(NO_FACETS);
    return <FilterPanel />;
  },
};

/** Opens on Rating, the first kind set; Edits shows its value too. */
export const TwoKindsSet: Story = {
  render: () => {
    useUi.getState().setFacets({ ...NO_FACETS, minRating: 3, edited: true });
    return <FilterPanel />;
  },
};
