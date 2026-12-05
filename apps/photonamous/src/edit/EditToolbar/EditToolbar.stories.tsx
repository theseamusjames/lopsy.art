import type { Meta, StoryObj } from '@storybook/react-vite';
import { Aperture, Bandage, CircleDashed, Film, Paintbrush, Palette, SquareCenterlineDashedVertical, Sun, Triangle } from 'lucide-react';
import { EditToolbar, type EditTool } from './EditToolbar';

const groups: EditTool[] = [
  { id: 'light', label: 'Light', title: 'Light: Tone, Curves, Local contrast', icon: <Sun size={16} aria-hidden />, isInUse: true },
  { id: 'color', label: 'Color', title: 'Color: Profile, White balance, …', icon: <Palette size={16} aria-hidden /> },
  { id: 'detail', label: 'Detail', title: 'Detail: Sharpening, Denoise', icon: <Triangle size={16} aria-hidden /> },
  { id: 'lens', label: 'Lens', title: 'Lens: Lens corrections, Edge Fringing', icon: <Aperture size={16} aria-hidden /> },
  { id: 'framing', label: 'Framing', title: 'Framing: Straighten, Perspective', icon: <SquareCenterlineDashedVertical size={16} aria-hidden /> },
  { id: 'finish', label: 'Finish', title: 'Finish: Vignette, Grain', icon: <Film size={16} aria-hidden />, isInUse: true },
];
const views: EditTool[] = [
  { id: 'mask', label: 'Mask', icon: <CircleDashed size={16} aria-hidden /> },
  { id: 'spot', label: 'Spot fixes', icon: <Bandage size={16} aria-hidden /> },
];

const meta: Meta<typeof EditToolbar> = {
  component: EditToolbar,
  args: {
    blocks: [groups, views],
    activeId: 'light',
    onSelect: () => undefined,
    actions: [{ id: 'lopsy', label: 'Edit in Lopsy', icon: <Paintbrush size={16} aria-hidden />, onClick: () => undefined }],
    column: { isHidden: false, onToggle: () => undefined },
  },
  decorators: [
    (Story) => (
      <div style={{ display: 'flex', height: 560 }}>
        <Story />
      </div>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof EditToolbar>;

/** Light shown; Light and Finish have tools in use. */
export const GroupShown: Story = {};

/** The column hidden: nothing pressed, Show at the foot. */
export const ColumnHidden: Story = { args: { activeId: null, column: { isHidden: true, onToggle: () => undefined } } };
