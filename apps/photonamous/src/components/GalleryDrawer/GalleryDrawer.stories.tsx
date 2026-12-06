import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { useUi, type GalleryTab } from '../../app/store';
import { NO_FACETS } from '../../library/finding';
import { withFakeLibrary } from '../../stories/fake-library';
import { GalleryDrawer } from './GalleryDrawer';

function Open({ initial }: { readonly initial: GalleryTab }) {
  const [tab, setTab] = useState<GalleryTab>(initial);
  const [isOpen, setIsOpen] = useState(true);
  if (!isOpen) return <button type="button" onClick={() => setIsOpen(true)}>Open</button>;
  return <GalleryDrawer tab={tab} onTab={setTab} onClose={() => setIsOpen(false)} />;
}

const meta: Meta<typeof GalleryDrawer> = {
  component: GalleryDrawer,
  decorators: [withFakeLibrary],
};

export default meta;
type Story = StoryObj<typeof GalleryDrawer>;

export const OnFilter: Story = {
  render: () => {
    useUi.getState().setFacets({ ...NO_FACETS, minRating: 4, edited: true });
    return <Open initial="filter" />;
  },
};

export const OnGroup: Story = {
  render: () => {
    useUi.getState().setGroupBy('month');
    return <Open initial="group" />;
  },
};

export const OnOrder: Story = { render: () => <Open initial="order" /> };
