import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fakeAssetIds, fakeLibrary, withFakeLibrary } from '../../stories/fake-library';
import { PhotoTile } from './PhotoTile';
import { assetItemId } from '../../library/items';
import { readId } from '@lopsy/photos-core/core/id';
import { StorageError } from '@lopsy/photos-core/core/errors';
import type { LibrarySession } from '@lopsy/photos-core/library/types';
import { connectionFor, setBackend } from '../../app/backend-registry';
import { FakeBackend } from '../../app/fake/fake-backend';
import { seedLibrary } from '../../app/fake/fake-seed';
import { FakeSession } from '../../app/fake/fake-session';
import { PreviewRefresher } from '../../app/preview-refresh';
import { useUi } from '../../app/store';

const meta: Meta<typeof PhotoTile> = {
  component: PhotoTile,
  decorators: [withFakeLibrary, (Story) => <div style={{ width: 220, height: 220, display: 'grid' }}><Story /></div>],
};

export default meta;
type Story = StoryObj<typeof PhotoTile>;

const [first, second, third] = fakeAssetIds(3);

export const Default: Story = { args: { itemId: assetItemId(first ?? readId('')), column: 1, index: 0, loads: true, selected: false, focused: false, tabbable: false, onPick: () => undefined, onOpen: () => undefined } };
export const Selected: Story = { args: { itemId: assetItemId(second ?? readId('')), column: 2, index: 1, loads: true, selected: true, focused: true, tabbable: true, onPick: () => undefined, onOpen: () => undefined } };
/** A tile kept in the page far from the view asks for no thumbnail: the placeholder, in the picture's shape. */
export const Waiting: Story = { args: { itemId: assetItemId(third ?? readId('')), column: 3, index: 2, loads: false, selected: false, focused: false, tabbable: false, onPick: () => undefined, onOpen: () => undefined } };

// ---- The picture's states while previews follow an edit (preview-refresh.ts) ----

/** The fake backend, with a background preview refresher for the libraries these stories make. */
class StoryBackend extends FakeBackend {
  readonly refreshers = new Map<LibrarySession, PreviewRefresher>();

  override getPreviewRefresh(session?: LibrarySession): PreviewRefresher | null {
    return session ? (this.refreshers.get(session) ?? null) : null;
  }
}

let backend: StoryBackend | null = null;

type PreviewStory = 'updating' | 'out-of-date' | 'sign-in' | 'failed';

const never = () => new Promise<never>(() => undefined);

/**
 * A library of one photo whose edit has just changed, with a refresher
 * whose render does what the story shows: never ends (updating), is held
 * by the Edit view being open (out of date), is refused for sign-in, or
 * fails.
 */
function stateLibrary(kind: PreviewStory): { session: FakeSession; itemId: ReturnType<typeof assetItemId> } {
  fakeLibrary();
  if (backend === null) {
    backend = new StoryBackend(24);
    setBackend(backend);
  }
  const session = new FakeSession('google-drive', 'Google Drive');
  seedLibrary(session, 1);
  const asset = [...session.getView().assets.values()][0];
  if (!asset) throw new Error('no photo');
  session.editRecipe(asset.primaryVersionId, { 'tone.exposure': 0.6, 'color.vibrance': 20 }, 'Preset');
  const refresher = new PreviewRefresher({
    source: session,
    isPaused: () => kind === 'out-of-date',
    render: () => {
      if (kind === 'sign-in') return Promise.reject(new StorageError('auth', 'Google Drive needs reconnecting'));
      if (kind === 'failed') return Promise.reject(new Error('This RAW file uses a compression this app does not read'));
      return never();
    },
    store: async () => undefined,
    reuse: () => undefined,
    ...(kind === 'sign-in' ? { signIn: { isNeeded: () => true, subscribe: () => () => undefined } } : {}),
  });
  backend.refreshers.set(session, refresher);
  refresher.start();
  return { session, itemId: assetItemId(asset.id) };
}

function StateTile({ kind }: { kind: PreviewStory }) {
  const [made] = useState(() => stateLibrary(kind));
  if (useUi.getState().connection?.session !== made.session) useUi.getState().setConnection(connectionFor(made.session, 'Google Drive'));
  return <PhotoTile itemId={made.itemId} column={1} index={0} loads selected={false} focused={false} tabbable onPick={() => undefined} onOpen={() => undefined} />;
}

/** Its version is rendering, or next in line: the turning ring, named "Updating". */
export const Updating: Story = { render: () => <StateTile kind="updating" /> };
/** Behind its edit and waiting its turn: the stored preview, with a quiet clock-back mark named "Preview out of date". */
export const OutOfDate: Story = { render: () => <StateTile kind="out-of-date" /> };
/** Set aside until Google Drive is signed in again: out of date, and its tooltip says why. */
export const OutOfDateWaitingForSignIn: Story = { render: () => <StateTile kind="sign-in" /> };
/** Its render failed: a "Not updated" mark, a button whose name, tooltip and message say why. */
export const Failed: Story = { render: () => <StateTile kind="failed" /> };
