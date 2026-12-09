/**
 * The one keydown handler for the app's shortcuts. A view binds itself with
 * the context it is in (`useShortcuts`); the newest binding whose context is
 * not null is the view in front, and the registry says which of its
 * commands a key runs. Before that, in order:
 *
 * - the character-key guard (`character-keys.ts`, capture phase) may have
 *   stopped a single-character key;
 * - the focused element: a text field keeps every key, a control the keys
 *   it answers itself (`@lopsy/ui/a11y/control-keys`), and a component that
 *   acted on a key prevented its default or stopped it;
 * - the layer stack (`@lopsy/ui/a11y/layers`, on the document): Escape goes
 *   to the newest dialog, popover, drawer or tool that takes it, and while a
 *   modal is open no shortcut runs.
 *
 * So Escape reaches a view's `back` only when nothing over it took it.
 *
 * A held key's auto-repeats run only the commands the registry marks
 * `repeats` (undo, redo, the brush size, moving through the library);
 * any other command's repeat is dropped, its default still prevented, as
 * the first press's was (#2010).
 */

import { useEffect, useRef } from 'react';
import { isControlKey, isTypingTarget } from '@lopsy/ui/a11y/control-keys';
import { hasOpenModal } from '@lopsy/ui/a11y/layers';
import { matchShortcut, repeatsIn, type CommandId, type ShortcutContext } from './registry';

/** Runs a command. False: it did not take the key, which then goes on as if no shortcut matched. */
export type CommandRunner = (command: CommandId, e: KeyboardEvent) => boolean | void;

interface Binding {
  readonly context: () => ShortcutContext | null;
  readonly run: CommandRunner;
}

const bindings: Binding[] = [];

/** What the shortcuts do with one keydown on the window. */
export function dispatchKey(e: KeyboardEvent): void {
  if (e.defaultPrevented || e.isComposing) return;
  if (isTypingTarget(e.target) || isControlKey(e, e.target) || hasOpenModal()) return;
  for (let i = bindings.length - 1; i >= 0; i--) {
    const binding = bindings[i];
    const context = binding?.context() ?? null;
    if (binding === undefined || context === null) continue;
    const command = matchShortcut(e, context);
    if (command === null) return;
    if (e.repeat && !repeatsIn(command, context)) e.preventDefault();
    else if (binding.run(command, e) !== false) e.preventDefault();
    return;
  }
}

/** Binds a view's commands until the returned function is called. The window's listener is there while any view is. */
export function bindShortcuts(context: () => ShortcutContext | null, run: CommandRunner): () => void {
  const binding: Binding = { context, run };
  bindings.push(binding);
  if (bindings.length === 1) window.addEventListener('keydown', dispatchKey);
  return () => {
    const at = bindings.indexOf(binding);
    if (at >= 0) bindings.splice(at, 1);
    if (bindings.length === 0) window.removeEventListener('keydown', dispatchKey);
  };
}

/**
 * A view's shortcuts while it is mounted. `context` is the view's context,
 * or a function read at each key that returns it (null while the view is
 * not the one in front); `run` is read at each key too, so it may close
 * over the latest render.
 */
export function useShortcuts(context: ShortcutContext | (() => ShortcutContext | null), run: CommandRunner): void {
  const live = useRef({ context, run });
  live.current = { context, run };
  useEffect(
    () =>
      bindShortcuts(
        () => {
          const c = live.current.context;
          return typeof c === 'function' ? c() : c;
        },
        (command, e) => live.current.run(command, e),
      ),
    [],
  );
}
