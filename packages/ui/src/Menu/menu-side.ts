import { useLayoutEffect, useState, type RefObject } from 'react';

/** Which edge of its button a drop-down menu lines up with: its left ('start') or its right ('end'). */
export type MenuSide = 'start' | 'end';

/** A span of the window from left to right, in CSS pixels. */
export interface Span {
  readonly left: number;
  readonly right: number;
}

const MARGIN = 8;

/**
 * A menu starts at its button's left edge, as menus do, and switches to
 * the right edge only when it would otherwise run out of `room`, the part
 * of the window it can be seen in (`visibleRoom`). The toolbar's buttons
 * move (the row wraps to the left when the details panel is open), so one
 * fixed side is wrong half the time. Where neither side fits, it takes the
 * one that shows more of the menu.
 */
export function menuSide(button: Span, menuWidth: number, room: Span): MenuSide {
  if (button.left + menuWidth + MARGIN <= room.right) return 'start';
  if (button.right - menuWidth - MARGIN >= room.left) return 'end';
  return room.right - button.left >= button.right - room.left ? 'start' : 'end';
}

/**
 * The part of the window that something placed inside `el` (a menu or a
 * popover positioned against it) can be seen in, across: the window, less
 * what each ancestor that clips its overflow cuts off. A grid column with
 * `overflow: hidden` beside a side panel ends at the panel's edge, and a
 * menu that crosses it is cut off there, under the panel, though the
 * window has room.
 */
export function visibleRoom(el: Element): Span {
  let left = 0;
  let right = document.documentElement.clientWidth;
  for (let node: Element | null = el; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
    if (getComputedStyle(node).overflowX === 'visible') continue;
    const rect = node.getBoundingClientRect();
    left = Math.max(left, rect.left + node.clientLeft);
    right = Math.min(right, rect.left + node.clientLeft + node.clientWidth);
  }
  return { left, right };
}

/**
 * `menuSide` for a button, worked out as its menu opens. `menuWidth` is the
 * menu's width in CSS pixels. The menu is placed in the button's parent,
 * so the room is what that parent's ancestors leave visible.
 */
export function useMenuSide(buttonRef: RefObject<HTMLElement | null>, isOpen: boolean, menuWidth: number): MenuSide {
  const [side, setSide] = useState<MenuSide>('start');
  useLayoutEffect(() => {
    const button = buttonRef.current;
    if (!isOpen || !button) return;
    const room = visibleRoom(button.parentElement ?? button);
    setSide(menuSide(button.getBoundingClientRect(), menuWidth, room));
  }, [buttonRef, isOpen, menuWidth]);
  return side;
}
