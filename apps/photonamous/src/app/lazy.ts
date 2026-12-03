/**
 * Code the start screen does not need, loaded when it is first shown: the
 * Edit view (and the engine it brings), the Grade screen and the library's
 * large dialogs each come in a chunk of their own. The service worker
 * precaches every chunk (scripts/vite-plugin-service-worker.ts), so they
 * open offline as before.
 */

import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

/** A named export as a lazy component: `lazyNamed(() => import('./X').then((m) => m.X))`. */
export function lazyNamed<P extends object>(load: () => Promise<ComponentType<P>>): LazyExoticComponent<ComponentType<P>> {
  return lazy(() => load().then((component) => ({ default: component })));
}

/** Runs `task` when the page is idle (or soon, where the browser has no idle callback: Safari). */
export function whenIdle(task: () => void, timeout = 2000): void {
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(task, { timeout });
  else window.setTimeout(task, 200);
}

/** The Edit slot's module. Also asked for once a library is open, so the first Edit does not wait for it. */
export const loadEditSlot = () => import('./EditSlot/EditSlot').then((m) => m.EditSlot);
