import type { Meta, StoryObj } from '@storybook/react-vite';
import { hueBarReadout } from '../hue-bar';
import { HueBar } from './HueBar';

const meta: Meta<typeof HueBar> = {
  component: HueBar,
  args: { readout: hueBarReadout([0.01, 0.31, 0, 0, 0, 0.12, 0, 0, 0.56], null, false) ?? { title: '', segments: [], lines: [] }, onShow: () => undefined },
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

/** A monochrome picture: by lightness, light at the top. */
export const Monochrome: Story = {
  args: {
    readout: hueBarReadout(null, Uint32Array.from({ length: 1024 }, (_, i) => (i >= 768 ? Math.round(40 * Math.exp(-(((i - 768 - 90) / 50) ** 2))) : 0)), true) ?? {
      title: '',
      segments: [],
      lines: [],
    },
  },
};

/** Not read yet: an empty bar. */
export const Unread: Story = { args: { readout: { title: 'The picture by hue', segments: [], lines: [] } } };
