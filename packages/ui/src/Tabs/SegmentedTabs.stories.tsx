import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { SegmentedTabs } from './SegmentedTabs';
import { useTabs } from './use-tabs';

const meta: Meta<typeof SegmentedTabs> = {
  component: SegmentedTabs,
};

export default meta;
type Story = StoryObj<typeof SegmentedTabs>;

const CHANNELS = [
  { id: 'luminance', label: 'Luminance' },
  { id: 'red', label: 'Red' },
  { id: 'green', label: 'Green' },
  { id: 'blue', label: 'Blue' },
] as const;
type Channel = (typeof CHANNELS)[number]['id'];

function Demo({ columns }: { readonly columns?: number }) {
  const [channel, setChannel] = useState<Channel>('luminance');
  const { tabProps, panelProps } = useTabs(
    CHANNELS.map((c) => c.id),
    channel,
    setChannel,
  );
  return (
    <div style={{ width: 260, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <SegmentedTabs label="Curve channel" tabs={CHANNELS} tabProps={tabProps} columns={columns} />
      <p {...panelProps}>The {channel} curve. The arrow keys, Home and End move between the tabs.</p>
    </div>
  );
}

export const OneRow: Story = { render: () => <Demo /> };

/** Rows of two, for long names. */
export const TwoColumns: Story = { render: () => <Demo columns={2} /> };
