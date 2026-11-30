import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fakeLibrary, withFakeLibrary } from '../../stories/fake-library';
import { ExportPreview, type ExportPreviewPhoto } from './ExportPreview';

const meta: Meta<typeof ExportPreview> = {
  component: ExportPreview,
  decorators: [withFakeLibrary],
};

export default meta;
type Story = StoryObj<typeof ExportPreview>;

function photos(count: number): ExportPreviewPhoto[] {
  const view = fakeLibrary().getView();
  const out: ExportPreviewPhoto[] = [];
  for (const version of view.versions.values()) {
    const asset = view.assets.get(version.assetId);
    if (!asset || out.length >= count) continue;
    out.push({ versionId: version.id, name: asset.fileName, thumb: version.thumb ?? null, screen: version.screen ?? null });
  }
  return out;
}

interface LiveProps {
  readonly count: number;
  readonly error?: string | null;
  /** Why the gamut warning cannot be shown for the choices, or null when it can. */
  readonly gamutUnavailable?: string | null;
  readonly startPressed?: boolean;
}

function Live({ count, error = null, gamutUnavailable = null, startPressed = false }: LiveProps) {
  const [index, setIndex] = useState(0);
  const [isActualSize, setIsActualSize] = useState(startPressed);
  const [isGamut, setIsGamut] = useState(startPressed);
  const list = photos(count);
  return (
    <ExportPreview
      photos={list}
      selectedIndex={index}
      onSelect={setIndex}
      url={null}
      isDrawing={error === null}
      error={error}
      fileName={list[index]?.name ?? null}
      fileSize={{ width: 1080, height: 1350 }}
      sizes={count > 2 ? '1080 × 1350 | 1350 × 1080' : '1080 × 1350'}
      isActualSize={isActualSize}
      onActualSizeChange={setIsActualSize}
      gamut={{
        label: 'Show colours outside sRGB',
        unavailable: gamutUnavailable,
        isPressed: isGamut,
        onChange: setIsGamut,
        shownWords: 'Colours outside sRGB are shown in grey.',
      }}
    />
  );
}

export const OnePhoto: Story = { render: () => <Live count={1} /> };

export const SeveralPhotos: Story = { render: () => <Live count={12} /> };

export const CouldNotBeDrawn: Story = {
  render: () => <Live count={3} error="The preview could not be drawn: this build has no engine to draw the preview with." />,
};

/** Both toggles pressed. The fake library has no engine, so the stored preview stands in and no 100 % drawing comes. */
export const TogglesPressed: Story = { render: () => <Live count={1} startPressed /> };

/** A Rec. 2020 file: the gamut warning is off, and its tooltip and description say why. */
export const GamutUnavailable: Story = { render: () => <Live count={1} gamutUnavailable="Rec. 2020 holds every colour the editor works in." /> };
