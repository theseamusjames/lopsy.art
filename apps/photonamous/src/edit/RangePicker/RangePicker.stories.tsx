import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { RangePicker } from './RangePicker';
import styles from './RangePicker.stories.module.css';

const meta: Meta<typeof RangePicker> = {
  component: RangePicker,
};

export default meta;
type Story = StoryObj<typeof RangePicker>;

/** Over a stage with a 400 × 240 document in its middle: a click on it says which document pixel it was; Escape ends it. */
function OverStage() {
  const [said, setSaid] = useState('Nothing picked yet');
  const [isOn, setIsOn] = useState(true);
  return (
    <div>
      <div className={styles.stage}>
        <div className={styles.picture} />
        {isOn && (
          <RangePicker
            imageBox={{ left: 40, top: 40, width: 400, height: 240 }}
            documentSize={{ width: 800, height: 480 }}
            onPick={(p) => setSaid(`Picked ${Math.round(p.x)}, ${Math.round(p.y)}`)}
            onCancel={() => setIsOn(false)}
          />
        )}
      </div>
      <p>{isOn ? said : 'Cancelled'}</p>
    </div>
  );
}

export const OnThePhoto: Story = {
  render: () => <OverStage />,
};
