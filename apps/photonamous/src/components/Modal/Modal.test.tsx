// @vitest-environment jsdom
import { act, StrictMode, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useInert } from '../../app/use-inert';
import { Popover } from '../Popover/Popover';
import { Modal } from './Modal';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

function mount(ui: React.ReactNode): HTMLElement {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(ui));
  return host;
}

function press(key: string, options: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options });
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(event);
  });
  return event;
}

function focused(): string {
  return document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent ?? '';
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

function Dialogs() {
  const [isOpen, setIsOpen] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setIsOpen(true)}>
        Open
      </button>
      {isOpen && (
        <Modal title="Settings" onClose={() => setIsOpen(false)} footer={<button type="button">Done</button>}>
          <input aria-label="Name" />
          <button type="button" onClick={() => setIsConfirming(true)}>
            Share
          </button>
          {isConfirming && (
            <Modal title="Share this?" onClose={() => setIsConfirming(false)}>
              <button type="button" data-autofocus>
                Share it
              </button>
            </Modal>
          )}
        </Modal>
      )}
    </>
  );
}

describe('Modal', () => {
  it('takes focus, keeps Tab inside, and gives focus back on Escape', () => {
    const host = mount(<Dialogs />);
    const open = host.querySelector('button');
    open?.focus();
    act(() => open?.click());
    expect(document.querySelector('[role="dialog"]')?.getAttribute('aria-labelledby')).toBeTruthy();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Settings');
    expect(focused()).toBe('Name');

    press('Tab');
    expect(focused()).toBe('Share');
    press('Tab');
    expect(focused()).toBe('Done');
    press('Tab');
    expect(focused()).toBe('Close');
    press('Tab', { shiftKey: true });
    expect(focused()).toBe('Done');

    press('Escape');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(open);
  });

  it('brings Tab back in when focus has fallen to the page', () => {
    const host = mount(<Dialogs />);
    act(() => host.querySelector('button')?.click());
    (document.activeElement as HTMLElement).blur();
    press('Tab');
    expect(focused()).toBe('Close');
  });

  it('closes only the topmost dialog on Escape, and its keys never reach the page', () => {
    const host = mount(<Dialogs />);
    const pageKeys = vi.fn();
    window.addEventListener('keydown', pageKeys);
    act(() => host.querySelector('button')?.click());
    const share = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Share');
    share?.focus();
    act(() => share?.click());
    expect(focused()).toBe('Share it');

    press('Tab');
    expect(focused()).toBe('Close');
    press('Tab');
    expect(focused()).toBe('Share it');

    press('Escape');
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    expect(focused()).toBe('Share');
    press('Enter');
    press('x');
    expect(pageKeys).not.toHaveBeenCalled();

    // The same keys from the page itself reach its shortcuts once the dialog is gone.
    press('Escape');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    press('x');
    expect(pageKeys).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', pageKeys);
  });
});

function Anchored() {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <div>
        <button type="button" aria-expanded={isOpen} onClick={() => setIsOpen((o) => !o)}>
          Saved
        </button>
        {isOpen && (
          <Popover label="Saving and storage" onClose={() => setIsOpen(false)}>
            <button type="button">Save now</button>
            <button type="button">Pause</button>
          </Popover>
        )}
      </div>
      <button type="button">Elsewhere</button>
    </>
  );
}

/** A page whose dialog's code comes after the page behind went inert, as a lazy dialog's does. */
function LateDialog({ isLoaded }: { isLoaded: boolean }) {
  const [isOpen, setIsOpen] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  useInert(page, isOpen);
  return (
    <>
      <div ref={page}>
        <button type="button" onClick={() => setIsOpen(true)}>
          Export
        </button>
      </div>
      {isOpen && isLoaded && (
        <Modal title="Export" onClose={() => setIsOpen(false)}>
          <button type="button">Save</button>
        </Modal>
      )}
    </>
  );
}

describe('Modal mounted after the page behind went inert', () => {
  it('gives focus back to what had it when the dialog was asked for, under StrictMode too', () => {
    // jsdom knows nothing of inert: as a browser does, an inert element takes no focus, and the one focused loses it.
    const isInert = (el: Element | null): boolean => el !== null && ((el as HTMLElement).inert === true || isInert(el.parentElement));
    const focus = HTMLElement.prototype.focus;
    const focusSpy = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, options?: FocusOptions) {
      if (!isInert(this)) focus.call(this, options);
    });
    const frames: FrameRequestCallback[] = [];
    const frameSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => frames.push(callback));
    try {
      const host = document.createElement('div');
      document.body.append(host);
      root = createRoot(host);
      const render = (isLoaded: boolean) =>
        act(() =>
          root?.render(
            <StrictMode>
              <LateDialog isLoaded={isLoaded} />
            </StrictMode>,
          ),
        );
      render(false);
      const opener = host.querySelector('button');
      opener?.focus();
      act(() => opener?.click());
      // A frame passes before the dialog's code has come: the page goes inert, and the opener loses focus.
      act(() => frames.splice(0).forEach((frame) => frame(0)));
      opener?.blur();
      expect(document.activeElement).toBe(document.body);
      render(true);
      expect(focused()).toBe('Save');
      press('Escape');
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      expect(document.activeElement).toBe(opener);
    } finally {
      focusSpy.mockRestore();
      frameSpy.mockRestore();
    }
  });
});

describe('Popover', () => {
  it('moves focus in on open and back to the trigger on Escape', () => {
    const host = mount(<Anchored />);
    const trigger = host.querySelector('button');
    trigger?.focus();
    act(() => trigger?.click());
    expect(focused()).toBe('Save now');
    const event = press('ArrowDown');
    expect(event.defaultPrevented).toBe(false);
    press('Escape');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('keeps the arrow and Enter keys from the page shortcuts, and closes when focus moves out', () => {
    const host = mount(<Anchored />);
    const pageKeys = vi.fn();
    window.addEventListener('keydown', pageKeys);
    act(() => host.querySelector('button')?.click());
    press('ArrowDown');
    press('Enter');
    expect(pageKeys).not.toHaveBeenCalled();
    // Letter shortcuts still reach the page while the popover is open.
    press('x');
    expect(pageKeys).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', pageKeys);

    const elsewhere = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Elsewhere');
    act(() => elsewhere?.focus());
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(elsewhere);
  });

  it('leaves focus alone when closed by a click elsewhere', () => {
    const host = mount(<Anchored />);
    const trigger = host.querySelector('button');
    trigger?.focus();
    act(() => trigger?.click());
    act(() => {
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).not.toBe(trigger);
  });
});
