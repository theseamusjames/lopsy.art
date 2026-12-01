import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { DEFAULT_EXPORT_SETTINGS, type ExportColorSpace, type ExportFormat } from '@lopsy/photos-core/export/types';
import { fitExportChoices } from '../../library/export-form';
import { DEFAULT_EXTRAS } from '../../library/export-size';
import { SettingsSection } from '../SettingsSection/SettingsSection';
import { ExportFileOptions } from './ExportFileOptions';

const meta: Meta<typeof ExportFileOptions> = {
  component: ExportFileOptions,
};

export default meta;
type Story = StoryObj<typeof ExportFileOptions>;

interface LiveProps {
  readonly hdrUnavailable: string | null;
  /** Whether the browser writes WebP; null while it has not said. */
  readonly canWebp?: boolean | null;
  readonly format?: ExportFormat;
  readonly colorSpace?: ExportColorSpace;
}

function Live({ hdrUnavailable, canWebp = true, format = 'jpeg', colorSpace = 'srgb' }: LiveProps) {
  const [state, setState] = useState(() => fitExportChoices({ ...DEFAULT_EXPORT_SETTINGS, format, colorSpace }, DEFAULT_EXTRAS));
  return (
    <SettingsSection title="File" level={3}>
      {(headingId) => (
        <ExportFileOptions
          settings={state.settings}
          extras={state.extras}
          headingId={headingId}
          disabled={false}
          canTiff
          canWebp={canWebp}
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

/** WebP chosen, with its quality and its two colour spaces. */
export const WebP: Story = { render: () => <Live hdrUnavailable={null} format="webp" /> };

/** A browser that cannot write WebP (Safari today): not offered, and a line says why. */
export const WithoutWebp: Story = { render: () => <Live hdrUnavailable={null} canWebp={false} /> };

/** A print space: Adobe RGB (1998) compatible for a JPEG, with the line under Colours that says what it is for. */
export const AdobeRgb: Story = { render: () => <Live hdrUnavailable={null} colorSpace="adobe-rgb" /> };

/** A 16-bit TIFF in ProPhoto (ROMM RGB), the widest space, offered only in 16 bits. */
export const ProPhotoTiff: Story = { render: () => <Live hdrUnavailable={null} format="tiff" colorSpace="prophoto" /> };
