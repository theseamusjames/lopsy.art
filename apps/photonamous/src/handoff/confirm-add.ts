/**
 * The question a receive page asks before it stores a save that names no
 * photo or document of this library (review D16): any page on Lopsy's
 * origin can open `?receive=`, so such a save is added only when the user
 * says so.
 */

import { showToast, useToasts } from '../app/toasts';

/** The words of the question. */
export function confirmAddMessage(name: string): string {
  return `Lopsy sent “${name}”. Add it to the library?`;
}

/**
 * Shows the question as a toast that stays, with **Add to library**.
 * Resolves true when that is pressed, false when the toast goes any other
 * way (Dismiss, Escape, pushed out by newer toasts).
 */
export function confirmAddToLibrary(name: string): Promise<boolean> {
  return new Promise((resolve) => {
    let isAnswered = false;
    let stop = (): void => {};
    const answer = (yes: boolean): void => {
      if (isAnswered) return;
      isAnswered = true;
      stop();
      resolve(yes);
    };
    const id = showToast(confirmAddMessage(name), null, { label: 'Add to library', run: () => answer(true) });
    stop = useToasts.subscribe((state) => {
      if (state.toasts.some((t) => t.id === id)) return;
      // The action's button closes the toast and then runs the action, in one handler: wait for it before taking the close as a no.
      queueMicrotask(() => answer(false));
    });
  });
}
