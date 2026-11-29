import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { DEFAULT_BORDER, FILM_BORDER_COLOR, type ExportFrame } from '@lopsy/photos-core/export/frame';
import { SettingsSection } from '../SettingsSection/SettingsSection';
import { ExportBorderOptions } from './ExportBorderOptions';

const meta: Meta<typeof ExportBorderOptions> = {
  component: ExportBorderOptions,
};

export default meta;
type Story = StoryObj<typeof ExportBorderOptions>;

function Live({ start }: { start: ExportFrame | undefined }) {
  const [frame, setFrame] = useState(start);
  return (
    <SettingsSection title="Border" level={3}>
      <ExportBorderOptions frame={frame} disabled={false} onChange={setFrame} />
    </SettingsSection>
  );
}

export const Off: Story = { render: () => <Live start={undefined} /> };

export const On: Story = {
  render: () => <Live start={{ canvas: null, background: '#ffffff', border: { ...DEFAULT_BORDER, outerRadius: 2, innerRadius: 1 } }} />,
};

export const FilmEdge: Story = {
  render: () => <Live start={{ canvas: null, background: '#ffffff', border: { ...DEFAULT_BORDER, color: FILM_BORDER_COLOR, filmEdge: true } }} />,
};
