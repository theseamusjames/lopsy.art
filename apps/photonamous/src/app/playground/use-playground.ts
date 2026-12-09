/**
 * The playground's two ways out, for the UI: connect Drive, and start
 * over.
 */

import { getPlaygroundBackend } from '../backend-registry';
import { useUi } from '../store';
import { CONNECT_PATH, PLAYGROUND_PATH } from './route';
import { trackPlayground } from './playground-events';

/** How long leaving waits for the last change to be saved in this browser. */
const SAVE_WAIT_MS = 1500;

/**
 * Connect Google Drive: the start screen, on its steps and Continue with
 * Google. The playground's changes are saved first; they stay in this
 * browser for a visit back.
 */
export async function connectFromPlayground(): Promise<void> {
  trackPlayground('connect_pressed');
  const session = useUi.getState().connection?.session;
  if (session) await Promise.race([session.syncNow().catch(() => undefined), new Promise((resolve) => setTimeout(resolve, SAVE_WAIT_MS))]);
  location.assign(CONNECT_PATH);
}

/** Start over: the playground's changes deleted from this browser, and the playground opened as new. */
export async function startPlaygroundOver(): Promise<void> {
  const session = useUi.getState().connection?.session;
  if (session) await getPlaygroundBackend().startOver(session);
  location.assign(PLAYGROUND_PATH);
}

/** Whether the playground keeps its changes in this browser (false: in this tab only). */
export function playgroundKept(): boolean {
  return getPlaygroundBackend().playground()?.kept ?? true;
}
