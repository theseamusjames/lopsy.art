import type { Meta, StoryObj } from '@storybook/react-vite';
import { useUi } from '../../app/store';
import { withFakeLibrary } from '../../stories/fake-library';
import { OrderMenu } from './OrderMenu';

const meta: Meta<typeof OrderMenu> = {
  component: OrderMenu,
  decorators: [withFakeLibrary, (Story) => <div style={{ height: 280 }}><Story /></div>],
};

export default meta;
type Story = StoryObj<typeof OrderMenu>;

export const DateNewestFirst: Story = {
  render: () => {
    useUi.getState().setSort({ key: 'captured', descending: true });
    return <OrderMenu />;
  },
};

export const NameAToZ: Story = {
  render: () => {
    useUi.getState().setSort({ key: 'name', descending: false });
    return <OrderMenu />;
  },
};
