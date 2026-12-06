import type { Meta, StoryObj } from '@storybook/react-vite';
import { useUi } from '../../app/store';
import type { GroupBy } from '../../library/grouping';
import { withFakeLibrary } from '../../stories/fake-library';
import { GroupTabs } from './GroupTabs';

/** Groups the story library and shows the groups as tabs, as Group and Groups as would. */
function groupedAsTabs(groupBy: GroupBy, width: number) {
  return (Story: () => React.ReactElement) => {
    const ui = useUi.getState();
    if (ui.groupBy !== groupBy) ui.setGroupBy(groupBy);
    if (ui.groupsAs !== 'tabs') ui.setGroupsAs('tabs');
    return (
      <div style={{ width }}>
        <Story />
      </div>
    );
  };
}

const meta: Meta<typeof GroupTabs> = {
  component: GroupTabs,
};

export default meta;
type Story = StoryObj<typeof GroupTabs>;

/** By rating on a wide strip: every tab fits. */
export const ByRating: Story = { decorators: [groupedAsTabs('rating', 900), withFakeLibrary] };

/** By day on a narrow strip: the tabs that fit, the rest in "N more". */
export const ByDayNarrow: Story = { decorators: [groupedAsTabs('day', 420), withFakeLibrary] };
