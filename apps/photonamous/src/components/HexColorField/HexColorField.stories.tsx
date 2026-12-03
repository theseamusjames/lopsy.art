import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { HexColorField, type ColorSwatch } from './HexColorField';

const meta: Meta<typeof HexColorField> = {
  component: HexColorField,
};

export default meta;
type Story = StoryObj<typeof HexColorField>;

function Live({ label, start, swatches }: { label: string; start: string; swatches?: readonly ColorSwatch[] }) {
  const [value, setValue] = useState(start);
  return <HexColorField label={label} value={value} onChange={setValue} {...(swatches ? { swatches } : {})} />;
}

export const Default: Story = { render: () => <Live label="Background" start="#ffffff" /> };

export const OwnSwatches: Story = {
  render: () => (
    <Live
      label="Border colour"
      start="#0b0b0c"
      swatches={[
        { label: 'White', color: '#ffffff' },
        { label: 'Film black', color: '#0b0b0c' },
      ]}
    />
  ),
};

export const Disabled: Story = {
  args: { label: 'Background', value: '#336699', disabled: true, onChange: () => {} },
};
