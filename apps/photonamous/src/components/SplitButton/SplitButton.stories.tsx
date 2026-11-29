import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { SplitButton, type SplitButtonOption } from './SplitButton';

const meta: Meta = {
  component: SplitButton,
};

export default meta;
type Story = StoryObj;

type Where = 'library' | 'both' | 'download';

const OPTIONS: readonly SplitButtonOption<Where>[] = [
  { id: 'library', label: 'Save to Google Drive', hint: 'The Exports folder of your library' },
  { id: 'both', label: 'Save and download', hint: 'To Google Drive, and to this computer' },
  { id: 'download', label: 'Download only', hint: 'To this computer; nothing is added to Google Drive' },
];

function Live() {
  const [where, setWhere] = useState<Where>('library');
  return <SplitButton options={OPTIONS} selectedId={where} onSelect={setWhere} onPress={() => {}} menuLabel="Where the export goes" />;
}

export const Default: Story = { render: () => <Live /> };

export const Off: Story = {
  render: () => <SplitButton options={OPTIONS} selectedId="both" onSelect={() => {}} onPress={() => {}} menuLabel="Where the export goes" isOff isMenuOff />,
};
