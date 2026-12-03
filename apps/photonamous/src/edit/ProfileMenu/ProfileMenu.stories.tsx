import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import type { DevelopProfile } from '../../engine/profiles';
import { SignInPrompt } from '../../components/SignInPrompt/SignInPrompt';
import { ProfileMenu, type ProfileMenuProps } from './ProfileMenu';

const meta: Meta<typeof ProfileMenu> = {
  component: ProfileMenu,
};

export default meta;
type Story = StoryObj<typeof ProfileMenu>;

const PROFILES: readonly DevelopProfile[] = [
  { id: 'camera', name: 'Camera' },
  { id: 'neutral', name: 'Neutral' },
  { id: 'monochrome', name: 'Monochrome' },
];

function Controlled(props: Omit<ProfileMenuProps, 'profileId' | 'onSelect' | 'profiles'>) {
  const [profileId, setProfileId] = useState('camera');
  return <ProfileMenu {...props} profiles={PROFILES} profileId={profileId} onSelect={(p) => setProfileId(p.id)} />;
}

export const Default: Story = {
  render: () => <Controlled isDisabled={false} />,
};

export const WithColorNote: Story = {
  render: () => (
    <Controlled
      isDisabled={false}
      note="Colour is approximate: this Sony RAW carries only part of the camera's colour matrix, so colours look less saturated than in the camera's own JPEG."
    />
  ),
};

function WithAmountStory() {
  const [value, setValue] = useState(100);
  return <Controlled isDisabled={false} amount={{ value, onChange: setValue, onCommit: setValue }} />;
}

/** A RAW photo's menu: the Amount slider under it. */
export const WithAmount: Story = {
  render: () => <WithAmountStory />,
};

const ADDED: readonly DevelopProfile[] = [
  { id: 'dcp:0123456789abcdef', name: 'Studio portrait' },
  { id: 'dcp:fedcba9876543210', name: 'Landscape' },
];

function WithAddedStory() {
  const [profileId, setProfileId] = useState('dcp:0123456789abcdef');
  const [value, setValue] = useState(100);
  return (
    <ProfileMenu
      isDisabled={false}
      profiles={PROFILES}
      added={ADDED}
      profileId={profileId}
      onSelect={(p) => setProfileId(p.id)}
      amount={{ value, onChange: setValue, onCommit: setValue }}
      onAddProfile={() => undefined}
    />
  );
}

/** Camera profiles the user added, after the photo's own, and Add profile…. */
export const WithAddedProfiles: Story = {
  render: () => <WithAddedStory />,
};

export const Adding: Story = {
  render: () => <Controlled isDisabled={false} onAddProfile={() => undefined} isAdding />,
};

/** On Drive with sign-in needed, Add profile… waits and says how to go on. */
export const AddingWaitsForSignIn: Story = {
  render: () => (
    <Controlled
      isDisabled={false}
      onAddProfile={() => undefined}
      isAdding
      waiting={<SignInPrompt sentence="Reconnect Google Drive to go on with the camera profile." />}
    />
  ),
};

export const Disabled: Story = {
  render: () => <Controlled isDisabled />,
};
