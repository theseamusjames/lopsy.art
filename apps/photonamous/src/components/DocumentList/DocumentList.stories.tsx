import type { Meta, StoryObj } from '@storybook/react-vite';
import { fakeAssetIds, withFakeLibrary } from '../../stories/fake-library';
import { DocumentList } from './DocumentList';
import { readId } from '@lopsy/photos-core/core/id';
import type { AssetId } from '@lopsy/photos-core/library/types';

const meta: Meta<typeof DocumentList> = {
  component: DocumentList,
  decorators: [withFakeLibrary],
};

export default meta;
type Story = StoryObj<typeof DocumentList>;

const [first] = fakeAssetIds(1);

export const NoDocuments: Story = { args: { assetId: readId<AssetId>(first ?? '') } };
