import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { DEFAULT_WATERMARK, type ExportWatermark } from '@lopsy/photos-core/export/watermark';
import { SettingsSection } from '../SettingsSection/SettingsSection';
import { ExportWatermarkOptions } from './ExportWatermarkOptions';

const meta: Meta<typeof ExportWatermarkOptions> = {
  component: ExportWatermarkOptions,
};

export default meta;
type Story = StoryObj<typeof ExportWatermarkOptions>;

function Live({ start, disabled = false }: { start: ExportWatermark | undefined; disabled?: boolean }) {
  const [watermark, setWatermark] = useState(start);
  return (
    <SettingsSection title="Watermark" level={3}>
      <ExportWatermarkOptions watermark={watermark} disabled={disabled} onChange={setWatermark} />
    </SettingsSection>
  );
}

/** Off: every control but the box is disabled, and keeps its value. */
export const Off: Story = { render: () => <Live start={undefined} /> };

/** Ticked with nothing typed: nothing is added, and the line under the field says so. */
export const NoText: Story = { render: () => <Live start={{ ...DEFAULT_WATERMARK, enabled: true }} /> };

export const On: Story = {
  render: () => <Live start={{ ...DEFAULT_WATERMARK, enabled: true, text: '© 2026 Ada Lovelace', font: 'mono', place: 'top-left', opacity: 0.5 }} />,
};

/** Off, with text typed earlier: kept, and shown in the disabled field. */
export const OffWithText: Story = { render: () => <Live start={{ ...DEFAULT_WATERMARK, text: '© 2026 Ada Lovelace' }} /> };

/** While an export runs. */
export const Disabled: Story = { render: () => <Live start={{ ...DEFAULT_WATERMARK, enabled: true, text: '© Ada' }} disabled /> };
