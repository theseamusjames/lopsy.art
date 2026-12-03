/**
 * What is open over the page, oldest first: dialogs, popovers, drawers, and
 * tools over a photo that take Escape. One listener on the document answers
 * for all of them, so Escape and Tab have one owner:
 *
 * - Escape goes to the newest layer that takes it (`onEscape`); a modal
 *   layer that takes none keeps it from the ones under it. An Escape typed
 *   in a text field is that layer's only when the field is inside it
 *   (`root`): one typed in a value field beside a tool over the photo is
 *   the field's, and the tool stays on.
 * - Tab stays inside the newest modal layer, and focus that lands behind it
 *   comes back in.
 *
 * The listener is on the document in the bubble phase: a control that
 * handles Escape itself (a menu, a field that drops what was typed)
 * prevents its default or stops it first. A layer whose element stops
 * every key on its way out (a modal dialog, so that its keys never reach
 * the page's shortcuts) passes them here with `answerLayerKey`. The page's
 * shortcuts listen on the window, after this: they see an Escape only when
 * no layer took it, and nothing at all while `hasOpenModal()`.
 */

import { isTypingTarget } from './control-keys';
import { nextTabStop, tabStops } from './focus-trap';

export interface Layer {
  readonly isModal: boolean;
}

/** What a layer does with keys and focus, read at the moment a key comes. */
export interface LayerKeys {
  /** The element it is drawn in: the Tab trap of a modal, and the fields whose Escape it takes. */
  readonly root: HTMLElement | null;
  /** Escape, when this layer is the one that answers it. Null: Escape passes it by (a modal keeps it). */
  readonly onEscape: (() => void) | null;
  /** Where focus that lands behind a modal layer goes; its first Tab stop by default. */
  readonly refocus?: ((root: HTMLElement) => void) | null;
}

interface OpenLayer extends Layer {
  readonly keys: () => LayerKeys;
}

const NO_KEYS: LayerKeys = { root: null, onEscape: null };

const open: OpenLayer[] = [];
const listeners = new Set<() => void>();

/** Opens a layer on top. `keys` is read each time a key or focus comes, so it may follow its owner's latest props. */
export function openLayer(isModal: boolean, keys: () => LayerKeys = () => NO_KEYS): Layer {
  const layer: OpenLayer = { isModal, keys };
  open.push(layer);
  if (open.length === 1) listen();
  changed();
  return layer;
}

export function closeLayer(layer: Layer): void {
  const at = open.indexOf(layer as OpenLayer);
  if (at < 0) return;
  open.splice(at, 1);
  if (open.length === 0) unlisten();
  changed();
}

export function isTopLayer(layer: Layer): boolean {
  return open[open.length - 1] === layer;
}

export function isTopModal(layer: Layer): boolean {
  return topModal() === layer;
}

/** Whether a modal dialog or drawer is open: the page behind it, and its shortcuts, are out of reach. */
export function hasOpenModal(): boolean {
  return topModal() !== null;
}

/** Calls `listener` whenever a layer opens or closes. */
export function subscribeLayers(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function changed(): void {
  for (const listener of listeners) listener();
}

function topModal(): OpenLayer | null {
  for (let i = open.length - 1; i >= 0; i--) {
    const layer = open[i];
    if (layer?.isModal) return layer;
  }
  return null;
}

/** Who answers an Escape pressed on `target`, if anyone. */
function escapeTaker(target: EventTarget | null): (() => void) | null {
  for (let i = open.length - 1; i >= 0; i--) {
    const layer = open[i];
    if (!layer) continue;
    const keys = layer.keys();
    if (keys.onEscape) {
      if (isTypingTarget(target) && !(target instanceof Node && keys.root?.contains(target))) return null;
      return keys.onEscape;
    }
    if (layer.isModal) return null;
  }
  return null;
}

/**
 * The layer stack's answer to a key: Escape to the layer that takes it,
 * Tab kept inside the newest modal. A key whose default was prevented has
 * been answered already.
 */
export function answerLayerKey(e: KeyboardEvent): void {
  if (e.defaultPrevented) return;
  if (e.key === 'Escape') {
    const taker = escapeTaker(e.target);
    if (!taker) return;
    e.preventDefault();
    e.stopPropagation();
    taker();
  } else if (e.key === 'Tab') {
    const modal = topModal();
    const root = modal?.keys().root;
    if (!root) return;
    e.preventDefault();
    (nextTabStop(root, document.activeElement, e.shiftKey) ?? root).focus();
  }
}

function onFocusIn(e: FocusEvent): void {
  const modal = topModal();
  if (!modal) return;
  const { root, refocus } = modal.keys();
  if (!root || !(e.target instanceof Node) || root.contains(e.target)) return;
  if (refocus) refocus(root);
  else (tabStops(root)[0] ?? root).focus();
}

function listen(): void {
  if (typeof document === 'undefined') return;
  document.addEventListener('keydown', answerLayerKey);
  document.addEventListener('focusin', onFocusIn);
}

function unlisten(): void {
  if (typeof document === 'undefined') return;
  document.removeEventListener('keydown', answerLayerKey);
  document.removeEventListener('focusin', onFocusIn);
}
