/**
 * Which keys belong to the focused element rather than to a page's
 * shortcuts: everything typed in a text field, and the keys a focused
 * control answers itself. Enter and Space press buttons, links, checkboxes,
 * radios, menu items and tabs; the arrows, Home, End, Page Up and Page Down
 * move sliders and step through radio groups, menus, tabs and lists, and
 * any control marked with `HANDLES_ARROW_KEYS_ATTR`. A grid cell is not a
 * control: its keys stay shortcuts.
 *
 * The contract with a page's shortcut handler: it listens on the window in
 * the bubble phase, leaves a key whose default was prevented, and asks
 * `isTypingTarget` and `isControlKey` before it acts. A component that
 * keeps a key from the page's shortcuts stops its propagation (a menu, a
 * radio group) or prevents its default (a key it has acted on). Escape is
 * the layer stack's first (`layers.ts`): the page sees it only when no
 * dialog, popover or tool took it.
 */

import { HANDLES_ARROW_KEYS_ATTR } from './arrow-keys';

const PRESSED_BY_ENTER_OR_SPACE = new Set([
  'button',
  'link',
  'checkbox',
  'radio',
  'switch',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'tab',
  'treeitem',
]);

const MOVED_BY_ARROWS = new Set([
  'slider',
  'spinbutton',
  'scrollbar',
  'radio',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'tab',
  'treeitem',
]);

const ARROW_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

const INPUT_ROLES: Readonly<Record<string, string>> = {
  checkbox: 'checkbox',
  radio: 'radio',
  range: 'slider',
  number: 'spinbutton',
  button: 'button',
  submit: 'button',
  reset: 'button',
  file: 'button',
  color: 'button',
  image: 'button',
};

export interface ControlKeyInput {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
}

/** Input types that take no typing: their keys are the page's, save the ones `isControlKey` leaves them. */
const UNTYPED_INPUTS = new Set(['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'color', 'image', 'hidden']);

/** Whether a key pressed on `target` is typing: in a text field, a select (its type-ahead) or editable text. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return tag === 'INPUT' && !UNTYPED_INPUTS.has((target as HTMLInputElement).type);
}

function roleOf(el: Element): string {
  const explicit = el.getAttribute('role')?.trim().split(/\s+/)[0];
  if (explicit) return explicit;
  switch (el.tagName) {
    case 'BUTTON':
    case 'SUMMARY':
      return 'button';
    case 'A':
      return el.hasAttribute('href') ? 'link' : '';
    case 'INPUT':
      return INPUT_ROLES[(el as HTMLInputElement).type] ?? '';
    default:
      return '';
  }
}

/** Whether the focused control does something with this key, so a shortcut must not take it. */
export function isControlKey(input: ControlKeyInput, target: EventTarget | null): boolean {
  if (typeof Element === 'undefined' || !(target instanceof Element)) return false;
  if (input.ctrlKey || input.metaKey || input.altKey) return false;
  if (ARROW_KEYS.has(input.key) && target.hasAttribute(HANDLES_ARROW_KEYS_ATTR)) return true;
  const role = roleOf(target);
  if (role === '') return false;
  if (input.key === 'Enter' || input.key === ' ') return PRESSED_BY_ENTER_OR_SPACE.has(role);
  if (ARROW_KEYS.has(input.key)) return MOVED_BY_ARROWS.has(role);
  return false;
}
