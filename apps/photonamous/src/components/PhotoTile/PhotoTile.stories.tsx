import type { Meta, StoryObj } from '@storybook/react-vite';
import { fakeAssetIds, withFakeLibrary } from '../../stories/fake-library';
import { PhotoTile } from './PhotoTile';

const meta: Meta<typeof PhotoTile> = {
  component: PhotoTile,
  decorators: [withFakeLibrary, (Story) => <div style={{ width: 220, height: 220, display: 'grid' }}><Story /></div>],
};

export default meta;
type Story = StoryObj<typeof PhotoTile>;

const [first, second, third] = fakeAssetIds(3);

export const Default: Story = { args: { assetId: first ?? '', column: 1, index: 0, loads: true, selected: false, focused: false, tabbable: false, onPick: () => undefined, onOpen: () => undefined } };
export const Selected: Story = { args: { assetId: second ?? '', column: 2, index: 1, loads: true, selected: true, focused: true, tabbable: true, onPick: () => undefined, onOpen: () => undefined } };
/** A tile kept in the page far from the view asks for no thumbnail: the placeholder, in the picture's shape. */
export const Waiting: Story = { args: { assetId: third ?? '', column: 3, index: 2, loads: false, selected: false, focused: false, tabbable: false, onPick: () => undefined, onOpen: () => undefined } };
