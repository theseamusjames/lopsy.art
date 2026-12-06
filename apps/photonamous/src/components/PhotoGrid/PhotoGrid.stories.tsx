import type { Meta, StoryObj } from '@storybook/react-vite';
import { fakeAssetIds, withFakeLibrary } from '../../stories/fake-library';
import { PhotoGrid } from './PhotoGrid';
import { assetItemId } from '../../library/items';
import { useOrderedIds } from '../../app/hooks';
import { useUi } from '../../app/store';

const meta: Meta<typeof PhotoGrid> = {
  component: PhotoGrid,
  decorators: [withFakeLibrary],
};

export default meta;
type Story = StoryObj<typeof PhotoGrid>;

const ids = fakeAssetIds(24);

export const Default: Story = { args: { orderedIds: ids.map(assetItemId) }, decorators: [(Story) => <div style={{ height: 520, display: 'flex' }}><Story /></div>] };

/** The library's grid as the app gives it: its tiles in grouped order, so it draws the groups' sections. */
function LibraryGrid() {
  return <PhotoGrid orderedIds={useOrderedIds()} />;
}

/** Grouped by rating: a header per group, the one in view pinned at the top. */
export const Sections: Story = {
  render: () => <LibraryGrid />,
  decorators: [
    (Story) => {
      const ui = useUi.getState();
      if (ui.groupBy !== 'rating') ui.setGroupBy('rating');
      return (
        <div style={{ height: 520, display: 'flex' }}>
          <Story />
        </div>
      );
    },
  ],
};
