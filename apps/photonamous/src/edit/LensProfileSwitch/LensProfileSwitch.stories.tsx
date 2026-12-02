import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { lensDataState, type LensCorrects } from '../../engine/lens';
import { LensProfileSwitch } from './LensProfileSwitch';

const meta: Meta<typeof LensProfileSwitch> = {
  component: LensProfileSwitch,
};

export default meta;
type Story = StoryObj<typeof LensProfileSwitch>;

function Controlled({ corrects, cameraHad = null, isDisabled = false }: { readonly corrects: LensCorrects | null | undefined; readonly cameraHad?: LensCorrects | null; readonly isDisabled?: boolean }) {
  // Unset until pressed: the photo then reads as it opened.
  const [profile, setProfile] = useState<boolean | null>(null);
  return (
    <div style={{ width: 280 }}>
      <LensProfileSwitch
        state={lensDataState(profile, corrects, cameraHad ?? corrects)}
        corrects={corrects}
        cameraHad={profile === null ? cameraHad : null}
        isDisabled={isDisabled}
        onChange={setProfile}
      />
    </div>
  );
}

/** A camera's DNG that corrects its distortion and colour fringes. */
export const WithLensData: Story = {
  render: () => <Controlled corrects={{ distortion: true, fringes: true, falloff: false }} />,
};

export const CorrectsEverything: Story = {
  render: () => <Controlled corrects={{ distortion: true, fringes: true, falloff: true }} />,
};

/** A Sony ARW whose camera had its distortion correction off: mixed until pressed, then all of it on. */
export const CameraHadPartOn: Story = {
  render: () => <Controlled corrects={{ distortion: true, fringes: true, falloff: false }} cameraHad={{ distortion: false, fringes: true, falloff: false }} />,
};

/** A Sony ARW whose camera had every correction off: the photo opens with none in use. */
export const CameraHadAllOff: Story = {
  render: () => <Controlled corrects={{ distortion: true, fringes: true, falloff: false }} cameraHad={{ distortion: false, fringes: false, falloff: false }} />,
};

/** A JPEG, or a RAW without lens data: off, unavailable, and why. */
export const NoLensData: Story = {
  render: () => <Controlled corrects={null} />,
};

/** While the photo loads: the recipe's value, no line yet. */
export const Loading: Story = {
  render: () => <Controlled corrects={undefined} isDisabled />,
};
