import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Images, Menu, SlidersHorizontal, Spline } from 'lucide-react';
import { EditMobileMenu, type EditMobileMenuItem } from './EditMobileMenu';

const meta: Meta<typeof EditMobileMenu> = {
  component: EditMobileMenu,
};

export default meta;
type Story = StoryObj<typeof EditMobileMenu>;

const ITEMS: EditMobileMenuItem[] = [
  { id: 'sections', label: 'Presets, versions and history', icon: <Menu size={20} aria-hidden /> },
  { id: 'edit', label: 'Edit', text: 'Edit', icon: <SlidersHorizontal size={18} aria-hidden /> },
  { id: 'mask', label: 'Mask', text: 'Mask', icon: <Spline size={18} aria-hidden /> },
  { id: 'filmstrip', label: 'Filmstrip', icon: <Images size={20} aria-hidden /> },
];

function Demo({ items }: { readonly items: readonly EditMobileMenuItem[] }) {
  const [openId, setOpenId] = useState<string | null>('edit');
  return (
    <div style={{ width: 390 }}>
      <EditMobileMenu items={items} openId={openId} onSelect={(id) => setOpenId((open) => (open === id ? null : id))} />
    </div>
  );
}

/** As the Edit view shows it on a phone, with the Edit drawer open. */
export const Default: Story = {
  render: () => <Demo items={ITEMS} />,
};

/** Mask is off while the photo loads. */
export const MaskUnavailable: Story = {
  render: () => <Demo items={ITEMS.map((item) => (item.id === 'mask' ? { ...item, isDisabled: true } : item))} />,
};
