// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AutoMode } from '../../engine/perspective-auto';
import { PerspectiveAutoMenu } from './PerspectiveAutoMenu';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

function mount(props: { isDisabled?: boolean; isBusy?: boolean; onChoose?: (mode: AutoMode) => void }) {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(<PerspectiveAutoMenu isDisabled={props.isDisabled ?? false} isBusy={props.isBusy ?? false} onChoose={props.onChoose ?? (() => undefined)} />));
  const button = host.querySelector<HTMLButtonElement>('button[aria-label="Auto Perspective"]');
  if (!button) throw new Error('no button');
  return { host, button };
}

describe('PerspectiveAutoMenu', () => {
  it('opens a menu of three choices, focused on the first, and gives the one chosen', () => {
    const onChoose = vi.fn();
    const { host, button } = mount({ onChoose });
    expect(button.getAttribute('aria-haspopup')).toBe('menu');
    act(() => button.click());
    expect(button.getAttribute('aria-expanded')).toBe('true');
    const items = [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
    expect(items.map((i) => i.textContent)).toEqual([
      expect.stringContaining('Upright'),
      expect.stringContaining('Level'),
      expect.stringContaining('Upright and level'),
    ]);
    expect(document.activeElement).toBe(items[0]);
    act(() => items[2]?.click());
    expect(onChoose).toHaveBeenCalledWith('both');
    expect(host.querySelector('[role="menu"]')).toBeNull();
  });

  it('opens from the keyboard and closes with Escape, focus back on the button', () => {
    const { host, button } = mount({});
    button.focus();
    act(() => button.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })));
    expect(host.querySelector('[role="menu"]')).not.toBeNull();
    const menu = host.querySelector<HTMLElement>('[role="menu"]');
    act(() => menu?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(host.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('is disabled while the photo cannot be edited, and says it is finding lines while it looks', () => {
    expect(mount({ isDisabled: true }).button.disabled).toBe(true);
    act(() => root?.unmount());
    const { button } = mount({ isBusy: true });
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.textContent).toContain('Finding');
  });
});
