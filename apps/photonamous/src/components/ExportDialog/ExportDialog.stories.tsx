import type { Meta, StoryObj } from '@storybook/react-vite';
import { fakeAssetIds, withFakeLibrary } from '../../stories/fake-library';
import { useUi } from '../../app/store';
import { selectOne } from '../../library/selection';
import { ExportDialog } from './ExportDialog';

const meta: Meta<typeof ExportDialog> = {
  component: ExportDialog,
  decorators: [withFakeLibrary],
};

export default meta;
type Story = StoryObj<typeof ExportDialog>;

const [first, second, third] = fakeAssetIds(3);

export const OnePhoto: Story = {
  render: () => {
    useUi.getState().setSelection(selectOne(first ?? ''));
    return <ExportDialog />;
  },
};

/** Several photos: the strip under the preview chooses which is shown. The fake library has no engine, so the stored previews stand in. */
export const SeveralPhotos: Story = {
  render: () => {
    useUi.getState().setSelection({ ids: new Set([first ?? '', second ?? '', third ?? '']), anchor: first ?? '', focus: first ?? '' });
    return <ExportDialog />;
  },
};
