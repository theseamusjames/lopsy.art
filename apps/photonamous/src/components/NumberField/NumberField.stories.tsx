import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { NumberField } from './NumberField';

const meta: Meta<typeof NumberField> = {
  component: NumberField,
};

export default meta;
type Story = StoryObj<typeof NumberField>;

function Live({ label, unit, min, max, step, start }: { label: string; unit: string; min: number; max: number; step?: number; start: number }) {
  const [value, setValue] = useState(start);
  return <NumberField label={label} unit={unit} min={min} max={max} {...(step !== undefined ? { step } : {})} value={value} onChange={setValue} />;
}

export const Pixels: Story = { render: () => <Live label="Width" unit="px" min={16} max={30000} start={1080} /> };

export const Percent: Story = { render: () => <Live label="Border width" unit="%" min={0.1} max={50} step={0.1} start={4} /> };

export const Disabled: Story = {
  args: { label: 'Height', unit: 'px', min: 16, max: 30000, value: 1350, disabled: true, onChange: () => {} },
};
