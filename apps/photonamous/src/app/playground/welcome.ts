/**
 * The playground's welcome: shown the first time this browser opens the
 * playground, over the Edit view once it is there (so the photo keeps
 * loading under it, and focus goes back to it), and never again once
 * dismissed. Start over forgets it (playground-storage.ts), as it forgets
 * everything else the playground kept: the visitor finds the playground
 * as a new visitor does.
 */

import { storedValue } from '../stored-value';
import { useUi } from '../store';
import { trackPlayground } from './playground-events';

export const WELCOMED_KEY = 'photonamous.playground.welcomed';

const welcomed = storedValue<boolean>(WELCOMED_KEY, (text) => text === '1', (value) => (value ? '1' : '0'));

/** Whether this browser has seen the welcome. */
export function hasBeenWelcomed(): boolean {
  return welcomed.read();
}

/** Dismissed: not shown again in this browser. */
export function markWelcomed(): void {
  welcomed.write(true);
}

/** Start over: shown again at the next open. */
export function forgetWelcome(): void {
  welcomed.clear();
}

/** Set when the playground opens for a browser not yet welcomed, until the welcome is shown. */
let armed = false;

/** The playground has opened: the welcome is due, if this browser has not seen it. */
export function armWelcome(): void {
  armed = !hasBeenWelcomed();
}

/**
 * Shows the welcome if it is due: called once the Edit view is on screen
 * (or at once, when the playground opens on its grid). It takes the place
 * of no other dialog, and "Use your own photos" waits until it is closed.
 */
export function showWelcomeIfDue(): void {
  if (!armed) return;
  armed = false;
  const ui = useUi.getState();
  if (ui.dialog !== null) return;
  ui.openDialog('welcome');
  trackPlayground('welcome_shown');
}

/** Tests only: as at a new page load. */
export function resetWelcomeForTests(): void {
  armed = false;
}
