import { useRef, type KeyboardEvent, type MouseEvent } from 'react';

/**
 * Lets focus go from a control that a pointer pressed: back to the nearest
 * container focus is sent to by script (`tabindex="-1"`: the Single view,
 * full screen, a Compare pane), or off it to the page when there is none.
 * Only while focus is inside `control`; a browser that leaves focus where
 * it was on a click (Safari) has nothing to undo.
 */
export function releaseFocus(control: HTMLElement): void {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !control.contains(active)) return;
  const home = control.parentElement?.closest<HTMLElement>('[tabindex="-1"]');
  if (home) home.focus({ preventScroll: true });
  else active.blur();
}

/** The handlers `useReleaseAfterPointer` puts on a control. */
export interface ReleaseAfterPointer {
  readonly onPointerDown: () => void;
  readonly onKeyDownCapture: (e: KeyboardEvent<HTMLElement>) => void;
  readonly onClick: (e: MouseEvent<HTMLElement>) => void;
}

/**
 * For a control that keeps the arrow keys while it has focus (a radio group
 * such as the stars): a choice made with the pointer gives focus back
 * (`releaseFocus`), so the arrows go on stepping through photos; one made
 * from the keyboard (Tab to it, then the arrows, Space or Enter) keeps it,
 * with its ring and its keys. Spread the result on the control's element.
 */
export function useReleaseAfterPointer(): ReleaseAfterPointer {
  const pressed = useRef(false);
  return {
    onPointerDown: () => {
      pressed.current = true;
    },
    // A key's click (Space, Enter) has no pointer press of its own.
    onKeyDownCapture: () => {
      pressed.current = false;
    },
    onClick: (e) => {
      if (!pressed.current) return;
      pressed.current = false;
      releaseFocus(e.currentTarget);
    },
  };
}
