import type { Meta, StoryObj } from '@storybook/react-vite';
import { fakeAssetIds, withFakeLibrary } from '../../stories/fake-library';
import { assetItemId } from '../../library/items';
import { GroupHeader } from './GroupHeader';

const meta: Meta<typeof GroupHeader> = {
  component: GroupHeader,
  decorators: [withFakeLibrary, (Story) => <div style={{ height: 44, maxWidth: 720 }}><Story /></div>],
};

export default meta;
type Story = StoryObj<typeof GroupHeader>;

const ids = fakeAssetIds(9).map(assetItemId);

export const Month: Story = { args: { group: { title: 'November 2026', spokenTitle: 'November 2026', count: ids.length, ids } } };

export const Rating: Story = { args: { group: { title: '★★★★', spokenTitle: '4 stars', count: 1, ids: ids.slice(0, 1) } } };

/** The line under the tab strip: no title, the tab names the group. */
export const UnderTabs: Story = { args: { group: { title: 'Fujifilm X-T5', spokenTitle: 'Fujifilm X-T5', count: ids.length, ids }, showsTitle: false } };
