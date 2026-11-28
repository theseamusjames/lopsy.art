import { useRef, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Drawer, type DrawerProps } from './Drawer';

const meta: Meta<typeof Drawer> = {
  component: Drawer,
};

export default meta;
type Story = StoryObj<typeof Drawer>;

function Demo({ side, isModal = true }: Pick<DrawerProps, 'side' | 'isModal'>) {
  const [isOpen, setIsOpen] = useState(true);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: 360 }}>
      <div style={{ flex: 1, padding: 16 }}>
        <button ref={trigger} type="button" aria-haspopup="dialog" aria-expanded={isOpen} onClick={() => setIsOpen((o) => !o)}>
          Library
        </button>
      </div>
      {isOpen && (
        <Drawer label="Library" side={side} isModal={isModal} anchor={trigger} onClose={() => setIsOpen(false)}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8, padding: 16 }}>
            <button type="button">All photos</button>
            <button type="button">Recent imports</button>
            <button type="button">Dropped</button>
          </div>
        </Drawer>
      )}
    </div>
  );
}

/** Over the page from the left, as a phone shows a list of places. */
export const Left: Story = {
  render: () => <Demo side="left" />,
};

/** Over the page from the right, as a phone shows a photo's details. */
export const Right: Story = {
  render: () => <Demo side="right" />,
};

/** Beside the page, at the bottom: the page above it stays in use. */
export const BesideThePage: Story = {
  render: () => <Demo side="bottom" isModal={false} />,
};
