import type { Meta, StoryObj } from '@storybook/react-vite';
import { useUi } from '../../app/store';
import { NO_FACETS } from '../../library/finding';
import { withFakeLibrary } from '../../stories/fake-library';
import { GalleryBar } from './GalleryBar';

const meta: Meta<typeof GalleryBar> = {
  component: GalleryBar,
  decorators: [withFakeLibrary, (Story) => <div style={{ width: 390 }}><Story /></div>],
};

export default meta;
type Story = StoryObj<typeof GalleryBar>;

export const NothingSet: Story = {
  render: () => {
    useUi.getState().setFacets(NO_FACETS);
    useUi.getState().setGroupBy('none');
    useUi.getState().setSort({ key: 'captured', descending: true });
    return <GalleryBar />;
  },
};

export const ThreeSet: Story = {
  render: () => {
    useUi.getState().setFacets({ ...NO_FACETS, minRating: 4, edited: true, cameras: ['X-T5'] });
    useUi.getState().setGroupBy('month');
    useUi.getState().setSort({ key: 'name', descending: false });
    return <GalleryBar />;
  },
};
