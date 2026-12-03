// @vitest-environment jsdom
import { act, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { closeLayer, hasOpenModal, isTopLayer, isTopModal, openLayer } from './layers';
import { useHasOpenModal, useLayer } from './use-layer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

function mount(ui: React.ReactNode): HTMLElement {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(ui));
  return host;
}

function press(key: string, on: Element | null = document.activeElement): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  act(() => {
    (on ?? document.body).dispatchEvent(event);
  });
  return event;
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

describe('layers', () => {
  it('gives Escape to the newest layer and Tab to the newest modal', () => {
    const dialogLayer = openLayer(true);
    const popover = openLayer(false);
    expect(isTopLayer(popover)).toBe(true);
    expect(isTopLayer(dialogLayer)).toBe(false);
    expect(isTopModal(dialogLayer)).toBe(true);
    expect(hasOpenModal()).toBe(true);

    const confirm = openLayer(true);
    expect(isTopModal(confirm)).toBe(true);
    expect(isTopModal(dialogLayer)).toBe(false);

    closeLayer(confirm);
    closeLayer(popover);
    expect(isTopLayer(dialogLayer)).toBe(true);
    closeLayer(dialogLayer);
    expect(isTopModal(dialogLayer)).toBe(false);
    expect(hasOpenModal()).toBe(false);
  });

  it('passes Escape by a layer that takes none, but not by a modal one', () => {
    const below = vi.fn();
    const under = openLayer(false, () => ({ root: null, onEscape: below }));
    const drawer = openLayer(false);
    press('Escape', document.body);
    expect(below).toHaveBeenCalledTimes(1);

    const dialog = openLayer(true);
    press('Escape', document.body);
    expect(below).toHaveBeenCalledTimes(1);
    for (const layer of [dialog, drawer, under]) closeLayer(layer);
  });
});

/** A value field beside a tool over the photo, and a panel with its own search field. */
function Page({ onToolEscape, onPage }: { onToolEscape: () => void; onPage: () => void }) {
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  return (
    <div onKeyDown={onPage}>
      <input aria-label="Angle" />
      <button type="button" onClick={() => setIsPanelOpen(true)}>
        Find
      </button>
      <Tool onEscape={onToolEscape} />
      {isPanelOpen && <Panel onClose={() => setIsPanelOpen(false)} />}
    </div>
  );
}

function Tool({ onEscape }: { onEscape: () => void }) {
  useLayer({ isModal: false, onEscape });
  return null;
}

function Panel({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayer({ isModal: false, root: ref, onEscape: onClose, focusOnOpen: (el) => el.querySelector<HTMLElement>('input')?.focus() });
  return (
    <div ref={ref} role="dialog" aria-label="Find">
      <input aria-label="Search" />
    </div>
  );
}

describe('useLayer', () => {
  it('leaves an Escape typed in a field beside a tool to the field', () => {
    const onToolEscape = vi.fn();
    const host = mount(<Page onToolEscape={onToolEscape} onPage={() => undefined} />);
    const angle = host.querySelector('input');
    angle?.focus();
    const typed = press('Escape');
    expect(onToolEscape).not.toHaveBeenCalled();
    expect(typed.defaultPrevented).toBe(false);

    host.querySelector('button')?.focus();
    const pressed = press('Escape');
    expect(onToolEscape).toHaveBeenCalledTimes(1);
    expect(pressed.defaultPrevented).toBe(true);
  });

  it('closes a panel on an Escape typed in its own field, and gives focus back', () => {
    const onToolEscape = vi.fn();
    const host = mount(<Page onToolEscape={onToolEscape} onPage={() => undefined} />);
    const find = host.querySelector('button');
    find?.focus();
    act(() => find?.click());
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Search');

    press('Escape');
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(onToolEscape).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(find);
  });

  it('keeps an Escape it took from the page', () => {
    const page = vi.fn();
    window.addEventListener('keydown', page);
    const host = mount(<Page onToolEscape={() => undefined} onPage={() => undefined} />);
    host.querySelector('button')?.focus();
    press('Escape');
    expect(page).not.toHaveBeenCalled();
    window.removeEventListener('keydown', page);
  });

  it('says when a modal layer opens and closes', () => {
    function Gate() {
      const isBlocked = useHasOpenModal();
      const [isOpen, setIsOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setIsOpen((o) => !o)}>
            {isBlocked ? 'blocked' : 'free'}
          </button>
          {isOpen && <Dialog />}
        </>
      );
    }
    function Dialog() {
      useLayer({ isModal: true });
      return null;
    }
    const host = mount(<Gate />);
    const button = host.querySelector('button');
    expect(button?.textContent).toBe('free');
    act(() => button?.click());
    expect(button?.textContent).toBe('blocked');
    act(() => button?.click());
    expect(button?.textContent).toBe('free');
  });
});
