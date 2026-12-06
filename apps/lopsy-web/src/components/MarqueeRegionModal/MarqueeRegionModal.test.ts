// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Root } from 'react-dom/client';

type Modules = [typeof import('react'), typeof import('react-dom/client'), typeof import('./MarqueeRegionModal')];
let mods: Modules;
let root: Root | null = null;
let container: HTMLElement;

beforeAll(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  mods = await Promise.all([import('react'), import('react-dom/client'), import('./MarqueeRegionModal')]);
}, 60_000);

afterEach(() => {
  mods[0].act(() => root?.unmount());
  root = null;
  container?.remove();
});

/** Types into a controlled number field as a person does: React hears the input event. */
function type(input: HTMLInputElement, value: string): void {
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  mods[0].act(() => {
    setValue.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('MarqueeRegionModal', () => {
  // Moved from e2e/marquee-region-modal.spec.ts, which keeps the click that opens it and the commits.
  it('zero-area region disables Select', () => {
    const [{ act, createElement }, { createRoot }, { MarqueeRegionModal }] = mods;
    const onConfirm = vi.fn();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root!.render(createElement(MarqueeRegionModal, {
      shape: 'rect',
      initialFrom: { x: 200, y: 150 },
      initialTo: { x: 300, y: 250 },
      onConfirm,
      onCancel: () => {},
    })));
    const field = (label: string) => container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
    const select = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Select')!;
    expect(container.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('Rectangular Selection');
    expect(select.disabled).toBe(false);

    type(field('To X'), field('From X').value);
    expect(select.disabled).toBe(true);
    expect(container.textContent).toContain('Region must have a width and height');
    act(() => select.click());
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
