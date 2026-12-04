import type { Meta, StoryObj } from '@storybook/react-vite';
import { withFakeLibrary } from '../../stories/fake-library';
import { LeftoverAction } from './LeftoverAction';
import { readId } from '@lopsy/photos-core/core/id';

const meta: Meta<typeof LeftoverAction> = {
  component: LeftoverAction,
  decorators: [withFakeLibrary],
};

export default meta;
type Story = StoryObj<typeof LeftoverAction>;

export const TwoLeftovers: Story = { args: { leftovers: [readId('file-a'), readId('file-b')], onDone: () => undefined } };
