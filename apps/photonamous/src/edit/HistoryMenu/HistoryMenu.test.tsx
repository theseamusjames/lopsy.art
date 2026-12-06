// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HistoryMenu, type HistoryMenuProps } from './HistoryMenu';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

function mount(props: Partial<HistoryMenuProps> = {}) {
  const onRevertToOriginal = vi.fn();
  const onCompactHistory = vi.fn();
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root?.render(
      <HistoryMenu canRevert canCompact isDisabled={false} onRevertToOriginal={onRevertToOriginal} onCompactHistory={onCompactHistory} {...props} />,
    ),
  );
  return { onRevertToOriginal, onCompactHistory };
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

const trigger = () => document.querySelector<HTMLButtonElement>('[data-history-menu]')!;
const item = (name: string) => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((e) => e.textContent?.includes(name))!;
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const button = (name: string) => [...(dialog()?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find((b) => b.textContent === name)!;

function open(name: string) {
  act(() => trigger().click());
  act(() => item(name).click());
}

describe('HistoryMenu', () => {
  it('is a named button that opens a menu of the two actions', () => {
    mount();
    expect(trigger().getAttribute('aria-label')).toBe('History options');
    expect(trigger().getAttribute('aria-haspopup')).toBe('menu');
    act(() => trigger().click());
    expect(document.querySelector('[role="menu"]')?.getAttribute('aria-label')).toBe('History options');
    expect([...document.querySelectorAll('[role="menuitem"]')].map((e) => e.textContent)).toEqual([
      'Revert to originalTake off every edit and clear History',
      'Reset to current valuesKeep the photo as it is; remove steps with no effect now',
    ]);
  });

  it('asks before reverting: Cancel has focus and does nothing; the named button reverts', () => {
    const { onRevertToOriginal, onCompactHistory } = mount();
    open('Revert to original');
    expect(dialog()?.textContent).toContain('Revert to original?');
    expect(dialog()?.textContent).toContain('This cannot be undone.');
    expect(document.activeElement?.textContent).toBe('Cancel');
    act(() => button('Cancel').click());
    expect(dialog()).toBeNull();
    expect(onRevertToOriginal).not.toHaveBeenCalled();

    open('Revert to original');
    act(() => button('Revert to original').click());
    expect(onRevertToOriginal).toHaveBeenCalledTimes(1);
    expect(onCompactHistory).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
  });

  it('asks before resetting; Escape does nothing', () => {
    const { onCompactHistory } = mount();
    open('Reset to current values');
    expect(dialog()?.textContent).toContain('Reset to current values?');
    expect(dialog()?.textContent).toContain('only the +14 step is left');
    expect(dialog()?.textContent).toContain('This cannot be undone');
    act(() => {
      (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    expect(dialog()).toBeNull();
    expect(onCompactHistory).not.toHaveBeenCalled();
    open('Reset to current values');
    act(() => button('Reset to current values').click());
    expect(onCompactHistory).toHaveBeenCalledTimes(1);
  });

  it('offers neither when there is nothing to do, and says why', () => {
    mount({ canRevert: false, canCompact: false });
    act(() => trigger().click());
    expect(item('Revert to original').getAttribute('aria-disabled')).toBe('true');
    expect(item('Revert to original').textContent).toContain('Nothing to revert');
    expect(item('Reset to current values').getAttribute('aria-disabled')).toBe('true');
    expect(item('Reset to current values').textContent).toContain('every step is in effect');
  });

  it('cannot be opened while the edit cannot change', () => {
    mount({ isDisabled: true });
    expect(trigger().disabled).toBe(true);
  });
});
