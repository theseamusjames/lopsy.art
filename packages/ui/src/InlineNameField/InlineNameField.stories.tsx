import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { InlineNameField } from './InlineNameField';

const meta: Meta<typeof InlineNameField> = {
  component: InlineNameField,
};

export default meta;
type Story = StoryObj<typeof InlineNameField>;

function Demo() {
  const [name, setName] = useState('Summer 2026');
  const [isRenaming, setIsRenaming] = useState(true);
  return (
    <div style={{ width: 240, display: 'flex', flexDirection: 'column', gap: 8 }}>
      {isRenaming ? (
        <InlineNameField
          initial={name}
          label="Album name"
          maxLength={80}
          onCommit={(next) => {
            setName(next);
            setIsRenaming(false);
          }}
          onCancel={() => setIsRenaming(false)}
        />
      ) : (
        <button type="button" onClick={() => setIsRenaming(true)}>
          {name} (rename)
        </button>
      )}
      <small>Enter or leaving the field keeps the name; Escape keeps the old one.</small>
    </div>
  );
}

export const Renaming: Story = { render: () => <Demo /> };
