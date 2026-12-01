import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import type { ColorCurve, CurvePoint } from '@lopsy/photos-core/library/recipe';
import { ColorCurveEditor } from './ColorCurveEditor';

const meta: Meta<typeof ColorCurveEditor> = {
  component: ColorCurveEditor,
};

export default meta;
type Story = StoryObj<typeof ColorCurveEditor>;

function Editable({ curve, label, start }: { curve: ColorCurve; label: string; start: CurvePoint[] }) {
  const [points, setPoints] = useState<CurvePoint[]>(start);
  return (
    <div style={{ width: 260 }}>
      <ColorCurveEditor curve={curve} label={label} points={points} onChange={setPoints} onCommit={setPoints} />
    </div>
  );
}

/** Neutral: the six colours' points on the middle line, over the hue spectrum. */
export const NeutralHue: Story = {
  render: () => <Editable curve="saturationByHue" label="Saturation by hue" start={[]} />,
};

/** Greens turned toward yellow, with a point that wraps round the seam at red. */
export const HueByHue: Story = {
  render: () => (
    <Editable
      curve="hueByHue"
      label="Hue by hue"
      start={[
        { x: 0.03, y: 0.6 },
        { x: 0.3, y: 0.5 },
        { x: 0.4, y: 0.38 },
        { x: 0.55, y: 0.5 },
        { x: 0.93, y: 0.5 },
      ]}
    />
  ),
};

/** Shadows desaturated, over the grey ramp of lightness. */
export const SaturationByLightness: Story = {
  render: () => (
    <Editable
      curve="saturationByLightness"
      label="Saturation by lightness"
      start={[
        { x: 0, y: 0.2 },
        { x: 0.35, y: 0.5 },
        { x: 1, y: 0.5 },
      ]}
    />
  ),
};

export const Disabled: Story = {
  render: () => (
    <div style={{ width: 260 }}>
      <ColorCurveEditor curve="lightnessByHue" label="Lightness by hue" points={[{ x: 0.7, y: 0.3 }]} isDisabled onChange={() => {}} onCommit={() => {}} />
    </div>
  ),
};
