import type { Meta, StoryObj } from '@storybook/react-vite';
import { ModalHost, LoadingOverlay } from './ModalHost';

const meta: Meta<typeof ModalHost> = {
  component: ModalHost,
  parameters: { layout: 'fullscreen' },
};

export default meta;
type Story = StoryObj<typeof ModalHost>;

export const NoModal: Story = {};

export const Loading: Story = {
  render: () => <LoadingOverlay message="Importing PSD file..." />,
};

/** A RAW import that cannot say how far it has got: the bar slides, and keeps sliding while the decode blocks the page. */
export const LoadingRaw: Story = {
  render: () => <LoadingOverlay message="Opening DNG…" detail="Large RAW files take a few seconds." progress={null} />,
};

/** A RAW import decoded in bands: the bar fills as they arrive. */
export const LoadingRawBands: Story = {
  render: () => <LoadingOverlay message="Opening RAF…" detail="Large RAW files take a few seconds." progress={0.4} />,
};
