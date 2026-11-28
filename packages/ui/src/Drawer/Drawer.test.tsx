// @vitest-environment jsdom
import { act, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { Drawer, type DrawerProps } from './Drawer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

type Options = Partial<Pick<DrawerProps, 'isModal' | 'closesOnOutsidePress' | 'closesOnEscape' | 'hasHeader'>>;

function Demo(options: Options) {
  const [isOpen, setIsOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={trigger} type="button" data-testid="trigger" onClick={() => setIsOpen((o) => !o)}>
        Library
      </button>
      <button type="button" data-testid="other">
        Elsewhere
      </button>
      {isOpen && (
        <Drawer label="Library" side="left" onClose={() => setIsOpen(false)} anchor={trigger} {...options}>
          <button type="button">All photos</button>
          <button type="button">Albums</button>
        </Drawer>
      )}
    </>
  );
}

function mount(options: Options = {}): HTMLButtonElement {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(<Demo {...options} />));
  return find('trigger');
}

function find(testId: string): HTMLButtonElement {
  const el = document.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`);
  if (!el) throw new Error(`no ${testId}`);
  return el;
}

/** Opens the drawer as a person does: focus on its button, then a press. */
function open(trigger: HTMLButtonElement): void {
  act(() => {
    trigger.focus();
    trigger.click();
  });
}

function key(name: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init });
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(event);
  });
  return event;
}

function pressOn(target: Element): void {
  act(() => {
    target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
  });
}

const drawer = () => document.querySelector<HTMLElement>('[data-drawer]');

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

describe('Drawer', () => {
  it('is a named modal dialog with a heading and a Close button', () => {
    open(mount());
    const panel = drawer();
    expect(panel?.getAttribute('role')).toBe('dialog');
    expect(panel?.getAttribute('aria-modal')).toBe('true');
    expect(panel?.getAttribute('aria-label')).toBe('Library');
    expect(panel?.querySelector('h2')?.textContent).toBe('Library');
    expect(panel?.querySelector('button')?.getAttribute('aria-label')).toBe('Close Library');
  });

  it('takes focus when it opens and gives it back to the button when it closes', () => {
    const trigger = mount();
    open(trigger);
    expect(document.activeElement).toBe(drawer());
    key('Escape');
    expect(drawer()).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('keeps Tab inside while it is modal, wrapping at both ends', () => {
    open(mount());
    const stops = [...(drawer()?.querySelectorAll('button') ?? [])];
    key('Tab');
    expect(document.activeElement).toBe(stops[0]);
    key('Tab', { shiftKey: true });
    expect(document.activeElement).toBe(stops[stops.length - 1]);
    key('Tab');
    expect(document.activeElement).toBe(stops[0]);
  });

  it('closes on its Close button and on a click on the dimmed page, not on a click inside', () => {
    const trigger = mount();
    open(trigger);
    act(() => drawer()?.querySelector<HTMLElement>('button:not([aria-label])')?.click());
    expect(drawer()).not.toBeNull();
    act(() => drawer()?.parentElement?.click());
    expect(drawer()).toBeNull();
    open(trigger);
    act(() => drawer()?.querySelector<HTMLElement>('[aria-label="Close Library"]')?.click());
    expect(drawer()).toBeNull();
  });

  it('beside the page it is a named group, without a heading, and leaves Tab alone', () => {
    open(mount({ isModal: false }));
    const panel = drawer();
    expect(panel?.getAttribute('role')).toBe('group');
    expect(panel?.hasAttribute('aria-modal')).toBe(false);
    expect(panel?.querySelector('h2')).toBeNull();
    expect(panel?.parentElement?.contains(find('other'))).toBe(true);
    expect(key('Tab').defaultPrevented).toBe(false);
  });

  it('beside the page a press outside closes it, but not a press on its own button', () => {
    const trigger = mount({ isModal: false });
    open(trigger);
    pressOn(trigger);
    expect(drawer()).not.toBeNull();
    pressOn(drawer() as HTMLElement);
    expect(drawer()).not.toBeNull();
    pressOn(find('other'));
    expect(drawer()).toBeNull();
  });

  it('stays open on a press outside, or on Escape, when told to', () => {
    open(mount({ isModal: false, closesOnOutsidePress: false, closesOnEscape: false }));
    pressOn(find('other'));
    expect(drawer()).not.toBeNull();
    expect(key('Escape').defaultPrevented).toBe(false);
    expect(drawer()).not.toBeNull();
  });
});
