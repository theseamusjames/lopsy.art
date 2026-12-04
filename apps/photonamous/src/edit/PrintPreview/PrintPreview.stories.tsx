import type { Meta, StoryObj } from '@storybook/react-vite';
import type { PrintProfile } from '@lopsy/photos-core/library/print-profiles';
import type { PrintProfileShelf } from '../print-preview';
import { PrintPreview } from './PrintPreview';
import { readId } from '@lopsy/photos-core/core/id';

/** Invented profiles: names only, no files (a story bakes nothing). */
function shelf(names: readonly string[]): PrintProfileShelf {
  const profiles: PrintProfile[] = names.map((name, i) => ({
    id: `story-${i}`,
    name,
    fileId: readId(`story-file-${i}`),
    device: i === 1 ? 'cmyk' : 'rgb',
    bytes: 1000,
    addedAt: '2026-12-01T00:00:00.000Z',
  }));
  return {
    profiles,
    add: async (p) => ({ id: 'story-new', name: p.name, fileId: readId('story-file-new'), device: p.device, bytes: p.content.size, addedAt: '2026-12-01T00:00:00.000Z' }),
    read: async () => new Blob([]),
    remove: async () => {},
  };
}

const describe = () => ({ description: 'Story profile', device: 'rgb' as const, class: 'output', version: '4.4', hasPerceptual: true, hasGamutTag: false, isMatrix: false });

const meta: Meta<typeof PrintPreview> = {
  component: PrintPreview,
  args: { describe },
};

export default meta;
type Story = StoryObj<typeof PrintPreview>;

/** No profile kept yet: the toggle opens the options, where one is added. */
export const NoProfiles: Story = {
  args: { shelf: shelf([]) },
};

export const WithProfiles: Story = {
  args: { shelf: shelf(['Lustre paper, studio printer', 'Coated press stock']) },
};

export const Disabled: Story = {
  args: { shelf: shelf(['Lustre paper, studio printer']), isDisabled: true },
};
