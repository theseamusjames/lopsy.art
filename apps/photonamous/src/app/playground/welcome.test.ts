// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { useUi } from '../store';
import { clearPlaygroundStorage, type PlaygroundStorageHost } from './playground-storage';
import { armWelcome, hasBeenWelcomed, markWelcomed, resetWelcomeForTests, showWelcomeIfDue, WELCOMED_KEY } from './welcome';

const noStorage: PlaygroundStorageHost = { opfsRoot: () => Promise.reject(new Error('none')), deleteDatabase: async () => undefined, hasIndexedDb: false };

describe('the playground’s welcome', () => {
  beforeEach(() => {
    localStorage.clear();
    resetWelcomeForTests();
    useUi.getState().closeDialog();
  });

  it('shows the first time, once the Edit view asks, and not before', () => {
    armWelcome();
    expect(useUi.getState().dialog).toBeNull();
    showWelcomeIfDue();
    expect(useUi.getState().dialog?.kind).toBe('welcome');
    // Asked again (the Edit view opening another photo): nothing more.
    useUi.getState().closeDialog();
    showWelcomeIfDue();
    expect(useUi.getState().dialog).toBeNull();
  });

  it('is not shown again once dismissed, at the next page load either', () => {
    markWelcomed();
    expect(localStorage.getItem(WELCOMED_KEY)).toBe('1');
    armWelcome();
    showWelcomeIfDue();
    expect(useUi.getState().dialog).toBeNull();
  });

  it('Start over forgets it, so the playground welcomes again as a new visitor', async () => {
    markWelcomed();
    await clearPlaygroundStorage(noStorage);
    expect(hasBeenWelcomed()).toBe(false);
    armWelcome();
    showWelcomeIfDue();
    expect(useUi.getState().dialog?.kind).toBe('welcome');
  });

  it('never stacks with Use your own photos: the welcome comes first', () => {
    armWelcome();
    showWelcomeIfDue();
    useUi.getState().askOwnPhotos('drop');
    expect(useUi.getState().dialog?.kind).toBe('welcome');
  });

  it('takes the place of no dialog already open', () => {
    useUi.getState().openDialog('settings');
    armWelcome();
    showWelcomeIfDue();
    expect(useUi.getState().dialog?.kind).toBe('settings');
  });
});
