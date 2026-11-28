import type { Meta, StoryObj } from '@storybook/react-vite';
import { withFakeLibrary } from '../../stories/fake-library';
import { HeaderMenu } from './HeaderMenu';

const meta: Meta<typeof HeaderMenu> = {
  component: HeaderMenu,
  decorators: [withFakeLibrary],
  args: {
    exportCount: 3,
    where: 'Google Drive',
    isLeaving: false,
    onExport: () => undefined,
    onSettings: () => undefined,
    onCloseLibrary: () => undefined,
  },
};

export default meta;
type Story = StoryObj<typeof HeaderMenu>;

export const Default: Story = {};

/** With nothing selected, Export says what it needs. */
export const NothingToExport: Story = { args: { exportCount: 0 } };
