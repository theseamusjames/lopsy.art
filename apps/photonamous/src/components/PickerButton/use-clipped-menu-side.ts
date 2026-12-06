import { useLayoutEffect, useState, type RefObject } from 'react';
import { menuSide, type MenuSide } from '@lopsy/ui/menu-side';

const CLIPS = new Set(['hidden', 'clip', 'auto', 'scroll']);

/** The right edge of what clips `el` sideways: its nearest ancestor that does not let it overflow, else the window. */
function clippingRight(el: HTMLElement): number {
  for (let parent = el.parentElement; parent !== null; parent = parent.parentElement) {
    if (CLIPS.has(getComputedStyle(parent).overflowX)) return parent.getBoundingClientRect().right;
  }
  return window.innerWidth;
}

/**
 * `useMenuSide`, measured against the column the menu is drawn in rather
 * than the window: the library's main column clips what runs past it
 * (the details panel can sit beside it), so a menu that would cross its
 * right edge lines up with its button's right edge instead.
 */
export function useClippedMenuSide(buttonRef: RefObject<HTMLElement | null>, isOpen: boolean, menuWidth: number): MenuSide {
  const [side, setSide] = useState<MenuSide>('start');
  useLayoutEffect(() => {
    const button = buttonRef.current;
    if (isOpen && button) setSide(menuSide(button.getBoundingClientRect().left, menuWidth, clippingRight(button)));
  }, [buttonRef, isOpen, menuWidth]);
  return side;
}
