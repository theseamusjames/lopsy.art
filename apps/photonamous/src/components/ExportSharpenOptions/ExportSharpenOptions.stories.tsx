import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ExportSharpen } from '@lopsy/photos-core/export/sharpen';
import { SettingsSection } from '../SettingsSection/SettingsSection';
import { ExportSharpenOptions } from './ExportSharpenOptions';

const meta: Meta<typeof ExportSharpenOptions> = {
  component: ExportSharpenOptions,
};

export default meta;
type Story = StoryObj<typeof ExportSharpenOptions>;

function Live({ start, disabled = false }: { start: ExportSharpen | undefined; disabled?: boolean }) {
  const [sharpen, setSharpen] = useState(start);
  return (
    <SettingsSection title="Size" level={3}>
      <ExportSharpenOptions sharpen={sharpen} disabled={disabled} onChange={setSharpen} />
    </SettingsSection>
  );
}

export const Off: Story = { render: () => <Live start={undefined} /> };

export const MattePaper: Story = { render: () => <Live start={{ for: 'matte', amount: 'high' }} /> };

/** While an export runs. */
export const Disabled: Story = { render: () => <Live start={{ for: 'screen', amount: 'standard' }} disabled /> };
