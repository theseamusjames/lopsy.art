// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditMobileMenu, type EditMobileMenuItem } from './EditMobileMenu';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

const ITEMS: EditMobileMenuItem[] = [
  { id: 'sections', label: 'Presets, versions and history', icon: <svg /> },
  { id: 'edit', label: 'Edit', text: 'Edit', icon: <svg /> },
  { id: 'mask', label: 'Mask', text: 'Mask', icon: <svg />, isDisabled: true },
];

function mount(openId: string | null, onSelect: (id: string) => void = () => undefined): HTMLButtonElement[] {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(<EditMobileMenu items={ITEMS} openId={openId} onSelect={onSelect} />));
  return [...host.querySelectorAll('button')];
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

describe('EditMobileMenu', () => {
  it('names every button, with or without words under its icon', () => {
    const buttons = mount(null);
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['Presets, versions and history', 'Edit', 'Mask']);
    expect(document.querySelector('[role="group"]')?.getAttribute('aria-label')).toBe('Panels');
  });

  it('says which drawer is open', () => {
    const buttons = mount('edit');
    expect(buttons.map((b) => b.getAttribute('aria-expanded'))).toEqual(['false', 'true', 'false']);
  });

  it('hands a press to the Edit view, but not on a button that is off', () => {
    const onSelect = vi.fn();
    const buttons = mount(null, onSelect);
    act(() => buttons[0]?.click());
    expect(onSelect).toHaveBeenCalledWith('sections');
    act(() => buttons[2]?.click());
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});
