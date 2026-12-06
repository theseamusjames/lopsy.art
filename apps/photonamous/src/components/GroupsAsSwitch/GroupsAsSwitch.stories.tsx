import type { Meta, StoryObj } from '@storybook/react-vite';
import { useUi } from '../../app/store';
import { GroupsAsSwitch } from './GroupsAsSwitch';

const meta: Meta<typeof GroupsAsSwitch> = {
  component: GroupsAsSwitch,
};

export default meta;
type Story = StoryObj<typeof GroupsAsSwitch>;

export const Sections: Story = {
  decorators: [
    (Story) => {
      useUi.getState().setGroupsAs('sections');
      return <Story />;
    },
  ],
};

export const Tabs: Story = {
  decorators: [
    (Story) => {
      useUi.getState().setGroupsAs('tabs');
      return <Story />;
    },
  ],
};
