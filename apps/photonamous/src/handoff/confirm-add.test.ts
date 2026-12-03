import { afterEach, describe, expect, it } from 'vitest';
import { useToasts } from '../app/toasts';
import { confirmAddMessage, confirmAddToLibrary } from './confirm-add';

function question() {
  return useToasts.getState().toasts.find((t) => t.message === confirmAddMessage('Poster'))!;
}

afterEach(() => {
  for (const t of useToasts.getState().toasts) useToasts.getState().dismiss(t.id);
});

describe('confirmAddToLibrary', () => {
  it('asks with a toast that stays, and Add to library says yes', async () => {
    const answer = confirmAddToLibrary('Poster');
    const toast = question();
    expect(toast.message).toBe('Lopsy sent “Poster”. Add it to the library?');
    expect(toast.action?.label).toBe('Add to library');
    // As the Toasts component does: close, then run the action.
    useToasts.getState().dismiss(toast.id);
    toast.action!.run();
    await expect(answer).resolves.toBe(true);
  });

  it('takes dismissing the question as a no', async () => {
    const answer = confirmAddToLibrary('Poster');
    useToasts.getState().dismiss(question().id);
    await expect(answer).resolves.toBe(false);
  });
});
