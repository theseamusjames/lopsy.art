import { useRef } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { CardDots } from './CardDots';

const meta: Meta<typeof CardDots> = {
  component: CardDots,
};

export default meta;
type Story = StoryObj<typeof CardDots>;

const NAMES = ['Histogram and profile', 'Straighten', 'White balance', 'Tone', 'Curves', 'Color'];

function Demo() {
  const row = useRef<HTMLDivElement>(null);
  return (
    <div style={{ width: 360 }}>
      <div ref={row} style={{ display: 'flex', overflowX: 'auto' }}>
        {NAMES.map((name) => (
          <section key={name} aria-label={name} style={{ flex: '0 0 300px', height: 160, padding: 12, borderRight: '1px solid #333' }}>
            {name}
          </section>
        ))}
      </div>
      <CardDots scroller={row} label="Edit sections" />
    </div>
  );
}

/** Six cards, one in view: scroll the row, or press a dot. */
export const Default: Story = {
  render: () => <Demo />,
};
