import type { Meta, StoryObj } from '@storybook/react-vite';
import { useUi } from '../../app/store';
import { withFakeLibrary } from '../../stories/fake-library';
import { GroupChips } from './GroupChips';

/**
 * The phone's jump chips: they show only in a phone-sized window, so set
 * the viewport to a phone to see them. The story library grouped by month.
 */
const meta: Meta<typeof GroupChips> = {
  component: GroupChips,
  decorators: [
    (Story) => {
      const ui = useUi.getState();
      if (ui.groupBy !== 'month') ui.setGroupBy('month');
      return (
        <div style={{ width: 360 }}>
          <Story />
        </div>
      );
    },
    withFakeLibrary,
  ],
  parameters: { viewport: { defaultViewport: 'mobile1' } },
};

export default meta;
type Story = StoryObj<typeof GroupChips>;

export const ByMonth: Story = {};
