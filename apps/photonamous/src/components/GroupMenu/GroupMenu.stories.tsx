import type { Meta, StoryObj } from '@storybook/react-vite';
import { useUi } from '../../app/store';
import { withFakeLibrary } from '../../stories/fake-library';
import { GroupMenu } from './GroupMenu';

const meta: Meta<typeof GroupMenu> = {
  component: GroupMenu,
  decorators: [withFakeLibrary, (Story) => <div style={{ height: 340 }}><Story /></div>],
};

export default meta;
type Story = StoryObj<typeof GroupMenu>;

export const NoGroups: Story = {
  render: () => {
    useUi.getState().setGroupBy('none');
    return <GroupMenu />;
  },
};

export const ByMonth: Story = {
  render: () => {
    useUi.getState().setGroupBy('month');
    return <GroupMenu />;
  },
};
