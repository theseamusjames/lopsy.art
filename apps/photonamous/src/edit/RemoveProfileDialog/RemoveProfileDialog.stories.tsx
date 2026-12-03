import type { Meta, StoryObj } from '@storybook/react-vite';
import { SignInPrompt } from '../../components/SignInPrompt/SignInPrompt';
import { RemoveProfileDialog } from './RemoveProfileDialog';

const meta: Meta<typeof RemoveProfileDialog> = {
  component: RemoveProfileDialog,
};

export default meta;
type Story = StoryObj<typeof RemoveProfileDialog>;

export const Default: Story = {
  render: () => <RemoveProfileDialog name="Studio portrait" where="Google Drive’s trash" onRemove={async () => undefined} onClose={() => undefined} />,
};

/** The library refused: the sentence shows in the dialog, which stays open. */
export const Refused: Story = {
  render: () => (
    <RemoveProfileDialog
      name="Studio portrait"
      where="the trash"
      onRemove={async () => {
        throw new Error('The profile could not be moved to the trash. Try again when you are online.');
      }}
      onClose={() => undefined}
    />
  ),
};

/** On Drive with sign-in needed: after Remove profile, the dialog waits for Reconnect and says so. */
export const WaitsForSignIn: Story = {
  render: () => (
    <RemoveProfileDialog
      name="Studio portrait"
      where="Google Drive’s trash"
      onRemove={() => new Promise<void>(() => undefined)}
      onClose={() => undefined}
      waiting={<SignInPrompt sentence="Reconnect Google Drive to go on with the camera profile." />}
    />
  ),
};
