import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { TargetedAdjust } from './TargetedAdjust';
import styles from './TargetedAdjust.stories.module.css';

const meta: Meta<typeof TargetedAdjust> = {
  component: TargetedAdjust,
};

export default meta;
type Story = StoryObj<typeof TargetedAdjust>;

type Field = 'hue' | 'saturation' | 'luminance';
const FIELDS: readonly { readonly id: Field; readonly label: string }[] = [
  { id: 'hue', label: 'Hue' },
  { id: 'saturation', label: 'Saturation' },
  { id: 'luminance', label: 'Luminance' },
];

/** Over a stage with a 400 × 240 document in its middle: a press and drag says where and how far; Escape puts the drag back, or ends the tool. */
function OverStage({ hasChoice }: { readonly hasChoice: boolean }) {
  const [field, setField] = useState<Field>('saturation');
  const [readout, setReadout] = useState<string | null>(null);
  const [said, setSaid] = useState('Nothing adjusted yet');
  const [isOn, setIsOn] = useState(true);
  return (
    <div>
      <div className={styles.stage}>
        <div className={styles.picture} />
        {isOn && (
          <TargetedAdjust<Field>
            imageBox={{ left: 40, top: 40, width: 400, height: 240 }}
            documentSize={{ width: 800, height: 480 }}
            hint={hasChoice ? `Drag up or down on a colour to change its ${field}; the sliders do it by keyboard · Esc to finish` : 'Drag up or down on a tone; the curve’s points do it by keyboard · Esc to finish'}
            readout={readout}
            {...(hasChoice ? { choice: { label: 'Adjust', options: FIELDS, value: field, onChange: setField } } : {})}
            onPress={(p) => setReadout(`Pressed at ${Math.round(p.x)}, ${Math.round(p.y)}`)}
            onDrag={(dy, isFine) => setReadout(`${Math.round(dy)} px up${isFine ? ', fine' : ''}`)}
            onRelease={() => {
              setSaid(readout ?? 'Released');
              setReadout(null);
            }}
            onCancelDrag={() => {
              setSaid('Drag put back');
              setReadout(null);
            }}
            onClose={() => setIsOn(false)}
          />
        )}
      </div>
      <p>{isOn ? said : 'Ended'}</p>
    </div>
  );
}

export const ColorByHue: Story = {
  render: () => <OverStage hasChoice />,
};

export const Curves: Story = {
  render: () => <OverStage hasChoice={false} />,
};
