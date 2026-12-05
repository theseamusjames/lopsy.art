import type { Meta, StoryObj } from '@storybook/react-vite';
import { hueBarSegments } from '../hue-bar';
import { HueBar } from './HueBar';

const meta: Meta<typeof HueBar> = {
  component: HueBar,
  args: { segments: hueBarSegments([0.01, 0.31, 0, 0, 0, 0.12, 0, 0, 0.56]), onShow: () => undefined },
  decorators: [
    (Story) => (
      <div style={{ width: 47, height: 129 }}>
        <Story />
      </div>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof HueBar>;

/** A warm photo: mostly neutral, then orange, blue and a sliver of red. */
export const Warm: Story = {};

/** Not read yet: an empty bar. */
export const Unread: Story = { args: { segments: [] } };
