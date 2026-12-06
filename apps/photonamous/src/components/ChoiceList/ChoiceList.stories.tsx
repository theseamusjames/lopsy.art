import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { ChoiceList, type Choice } from './ChoiceList';

type Fruit = 'apple' | 'pear' | 'plum';

const CHOICES: readonly Choice<Fruit>[] = [
  { id: 'apple', name: 'Apple' },
  { id: 'pear', name: 'Pear' },
  { id: 'plum', name: 'Plum' },
];

function Radios() {
  const [selected, setSelected] = useState<Fruit>('pear');
  return <ChoiceList variant="radios" label="Fruit" choices={CHOICES} selected={selected} onPick={setSelected} detail="Ripe first" />;
}

const meta: Meta<typeof ChoiceList> = {
  component: ChoiceList,
  decorators: [(Story) => <div style={{ width: 280 }}><Story /></div>],
};

export default meta;
type Story = StoryObj<typeof ChoiceList>;

/** The phone's form: its own radio group, the arrows move and choose. */
export const AsRadios: Story = { render: () => <Radios /> };

/** The rows a menu holds (in the app, inside `@lopsy/ui/Menu`). */
export const AsMenuRows: Story = {
  render: () => (
    <div role="menu" aria-label="Fruit">
      <ChoiceList variant="menu" label="Fruit" choices={CHOICES} selected="apple" onPick={() => undefined} />
    </div>
  ),
};
