import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { DEFAULT_EXPORT_SETTINGS } from '@lopsy/photos-core/export/types';
import { fitExportChoices } from '../../library/export-form';
import { DEFAULT_EXTRAS } from '../../library/export-size';
import { SettingsSection } from '../SettingsSection/SettingsSection';
import { ExportFileOptions } from './ExportFileOptions';

const meta: Meta<typeof ExportFileOptions> = {
  component: ExportFileOptions,
};

export default meta;
type Story = StoryObj<typeof ExportFileOptions>;

function Live({ hdrUnavailable }: { hdrUnavailable: string | null }) {
  const [state, setState] = useState(() => fitExportChoices(DEFAULT_EXPORT_SETTINGS, DEFAULT_EXTRAS));
  return (
    <SettingsSection title="File" level={3}>
      {(headingId) => (
        <ExportFileOptions
          settings={state.settings}
          extras={state.extras}
          headingId={headingId}
          disabled={false}
          canTiff
          hdrUnavailable={hdrUnavailable}
          onChange={(patch, extras = {}) => setState((s) => fitExportChoices({ ...s.settings, ...patch }, { ...s.extras, ...extras }))}
        />
      )}
    </SettingsSection>
  );
}

export const Default: Story = { render: () => <Live hdrUnavailable={null} /> };

export const WithoutHdr: Story = {
  render: () => <Live hdrUnavailable="HDR files are not available: this GPU cannot render in floating point." />,
};
