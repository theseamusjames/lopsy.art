import type { Meta, StoryObj } from '@storybook/react-vite';
import { fakeAssetIds, withFakeLibrary } from '../../stories/fake-library';
import { useUi } from '../../app/store';
import { selectOne } from '../../library/selection';
import { ExportDialog } from './ExportDialog';
import { readId } from '@lopsy/photos-core/core/id';
import { assetItemId } from '../../library/items';

const meta: Meta<typeof ExportDialog> = {
  component: ExportDialog,
  decorators: [withFakeLibrary],
};

export default meta;
type Story = StoryObj<typeof ExportDialog>;

const [first, second, third] = fakeAssetIds(3);

export const OnePhoto: Story = {
  render: () => {
    useUi.getState().setSelection(selectOne(assetItemId(first ?? readId(''))));
    return <ExportDialog />;
  },
};

/** Several photos: the strip under the preview chooses which is shown. The fake library has no engine, so the stored previews stand in. */
export const SeveralPhotos: Story = {
  render: () => {
    useUi.getState().setSelection({ ids: new Set([first, second, third].map((id) => assetItemId(id ?? readId('')))), anchor: assetItemId(first ?? readId('')), focus: assetItemId(first ?? readId('')) });
    return <ExportDialog />;
  },
};
