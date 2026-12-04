import type { Meta, StoryObj } from '@storybook/react-vite';
import { fakeAssetIds, withFakeLibrary } from '../../stories/fake-library';
import { Preview } from './Preview';
import { readId } from '@lopsy/photos-core/core/id';
import type { ItemId } from '../../library/items';

const meta: Meta<typeof Preview> = {
  component: Preview,
  decorators: [withFakeLibrary, (Story) => <div style={{ width: 480, height: 320, display: 'flex' }}><Story /></div>],
};

export default meta;
type Story = StoryObj<typeof Preview>;

const [first] = fakeAssetIds(1);

export const Fit: Story = { args: { itemId: readId<ItemId>(first ?? '') } };
