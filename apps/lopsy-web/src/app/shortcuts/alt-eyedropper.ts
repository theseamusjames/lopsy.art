import { useUIStore } from '../ui-store';
import { runKeyCommand } from './key-bindings';
import type { ToolId } from '../../types';

/** The tools from which holding Option (Alt) picks colours (#2035). */
const PICK_FROM: ReadonlySet<ToolId> = new Set<ToolId>(['brush', 'pencil']);

/** The tool to return to when Option is released; null while not held. */
let heldFrom: ToolId | null = null;

/**
 * Option (Alt) pressed on its own with the Brush or Pencil selects the
 * Eyedropper until it is released, for a quick colour swap. Not while a
 * stroke is under way: the stroke keeps its tool. Returns whether the key
 * was taken.
 */
export function handleAltEyedropperDown(e: KeyboardEvent): boolean {
  if (e.key !== 'Alt' || e.metaKey || e.ctrlKey || e.shiftKey) return false;
  if (heldFrom !== null) return true;
  const ui = useUIStore.getState();
  if (!PICK_FROM.has(ui.activeTool) || ui.isInteracting) return false;
  heldFrom = ui.activeTool;
  // On Windows a lone Alt would otherwise move focus to the browser's menu.
  e.preventDefault();
  runKeyCommand('altEyedropper', { tool: 'eyedropper' });
  return true;
}

/**
 * Option released (or the window lost focus while it was held): back to the
 * tool it was pressed with, unless another tool was chosen meanwhile.
 */
export function releaseAltEyedropper(): void {
  if (heldFrom === null) return;
  const back = heldFrom;
  heldFrom = null;
  if (useUIStore.getState().activeTool !== 'eyedropper') return;
  runKeyCommand('altEyedropperRelease', { tool: back });
}

/** Whether Option is holding the Eyedropper now (tests). */
export function isAltEyedropperHeld(): boolean {
  return heldFrom !== null;
}
