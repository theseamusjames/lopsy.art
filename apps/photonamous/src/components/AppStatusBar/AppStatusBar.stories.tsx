import type { Meta, StoryObj } from '@storybook/react-vite';
import { StatusBarContent } from './AppStatusBar';
import { ExportStatusNote } from '../ExportStatus/ExportStatus';
import { exportStatusWords } from '../ExportStatus/export-status-text';

const meta: Meta<typeof StatusBarContent> = {
  component: StatusBarContent,
  args: {
    status: { renderer: 'wgpu', isEightBit: false, display: { isDisplayP3: true, isHdr: false }, isScreenHdr: false, isHdrView: true },
    editSizes: null,
    isEditing: false,
    shownCount: 1234,
    selectedCount: 0,
  },
};

export default meta;
type Story = StoryObj<typeof StatusBarContent>;

/** The library: how many photos are shown. */
export const Library: Story = {};

/** The library with photos selected. */
export const Selected: Story = { args: { selectedCount: 12 } };

/** The Edit view: the photo's size and the working size it is edited at. */
/** An upload under way shows at the right in every view, the Edit view's too. */
export const Uploading: Story = {
  args: { isEditing: true, editSizes: { photo: { width: 6240, height: 4160 }, working: { width: 3072, height: 2045 } }, upload: 'Uploading 121 of 248…' },
};

export const Editing: Story = {
  args: { isEditing: true, editSizes: { photo: { width: 6240, height: 4160 }, working: { width: 3072, height: 2045 } } },
};

/** A GPU without float render targets: photos are developed with the baked look in 8 bits, on an sRGB display. */
export const EightBit: Story = {
  args: { status: { renderer: 'webgl', isEightBit: true, display: { isDisplayP3: false, isHdr: false }, isScreenHdr: false, isHdrView: true } },
};

/** An HDR display on WebGPU: the bar says HDR, with the switch to the ordinary screen's view beside it (here on). */
export const Hdr: Story = {
  args: {
    isEditing: true,
    editSizes: { photo: { width: 6240, height: 4160 }, working: { width: 3072, height: 2045 } },
    status: { renderer: 'wgpu', isEightBit: false, display: { isDisplayP3: true, isHdr: true }, isScreenHdr: true, isHdrView: true },
  },
};

/** An export under way with its dialog closed, first at the right; a press opens the dialog on it. */
export const Exporting: Story = {
  args: {
    selectedCount: 50,
    exportNote: (
      <ExportStatusNote
        words={exportStatusWords({ total: 50, done: 11, failures: [], stopped: 0, finished: false }, 'library')}
        onOpen={() => {}}
        onDismiss={() => {}}
      />
    ),
  },
};

/** How a stopped export ended, until the dialog has shown it or it is dismissed; in the Edit view too. */
export const ExportStopped: Story = {
  args: {
    isEditing: true,
    editSizes: { photo: { width: 6240, height: 4160 }, working: { width: 3072, height: 2045 } },
    exportNote: (
      <ExportStatusNote
        words={exportStatusWords({ total: 50, done: 6, failures: [], stopped: 44, finished: true }, 'library')}
        onOpen={() => {}}
        onDismiss={() => {}}
      />
    ),
  },
};
