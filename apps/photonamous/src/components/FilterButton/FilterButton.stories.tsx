import type { Meta, StoryObj } from '@storybook/react-vite';
import { useUi } from '../../app/store';
import { NO_FACETS, type FacetFilter } from '../../library/finding';
import { withFakeLibrary } from '../../stories/fake-library';
import { FilterButton } from './FilterButton';

const meta: Meta<typeof FilterButton> = {
  component: FilterButton,
  decorators: [withFakeLibrary, (Story) => <div style={{ height: 520 }}><Story /></div>],
};

export default meta;
type Story = StoryObj<typeof FilterButton>;

function withFacets(facets: FacetFilter) {
  return () => {
    useUi.getState().setFacets(facets);
    return <FilterButton />;
  };
}

export const NothingSet: Story = { render: withFacets(NO_FACETS) };

export const OneValue: Story = { render: withFacets({ ...NO_FACETS, edited: true }) };

export const LongName: Story = { render: withFacets({ ...NO_FACETS, lenses: ['XF16-55mmF2.8 R LM WR II'] }) };

export const ThreeFilters: Story = { render: withFacets({ ...NO_FACETS, minRating: 4, edited: true, labels: ['red', 'green'] }) };
