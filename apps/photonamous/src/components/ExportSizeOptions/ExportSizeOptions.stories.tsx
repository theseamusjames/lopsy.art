import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { DEFAULT_EXPORT_SETTINGS, type ExportSettings } from '@lopsy/photos-core/export/types';
import { fitExportChoices } from '../../library/export-form';
import { DEFAULT_EXTRAS } from '../../library/export-size';
import { SettingsSection } from '../SettingsSection/SettingsSection';
import { ExportSizeOptions } from './ExportSizeOptions';

const meta: Meta<typeof ExportSizeOptions> = {
  component: ExportSizeOptions,
};

export default meta;
type Story = StoryObj<typeof ExportSizeOptions>;

function Live({ start, deviceNote = null }: { start: ExportSettings; deviceNote?: string | null }) {
  const [state, setState] = useState(() => fitExportChoices(start, DEFAULT_EXTRAS));
  return (
    <SettingsSection title="Size" level={3}>
      {(headingId) => (
        <ExportSizeOptions
          settings={state.settings}
          extras={state.extras}
          headingId={headingId}
          disabled={false}
          deviceNote={deviceNote}
          onChange={(patch, extras = {}) => setState((s) => fitExportChoices({ ...s.settings, ...patch }, { ...s.extras, ...extras }))}
        />
      )}
    </SettingsSection>
  );
}

export const Original: Story = { render: () => <Live start={DEFAULT_EXPORT_SETTINGS} /> };

export const FixedSize: Story = {
  render: () => <Live start={{ ...DEFAULT_EXPORT_SETTINGS, frame: { canvas: { width: 1080, height: 1350 }, background: '#ffffff', border: null } }} />,
};

export const LargerThanTheGpu: Story = {
  render: () => (
    <Live
      start={DEFAULT_EXPORT_SETTINGS}
      deviceNote="This photo is 12000 × 8000 pixels, more than this device’s graphics can edit at once (8192 on a side). It is exported at its full size, a part at a time."
    />
  ),
};
