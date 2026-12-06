// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Root } from 'react-dom/client';

/**
 * #1968: the Shape options' Fill and Stroke swatches were both named
 * "Color: rgb(…)"; each now says what it is for (moved from
 * e2e/shape-swatch-names-1968.spec.ts).
 */
type Modules = [
  typeof import('react'),
  typeof import('react-dom/client'),
  typeof import('../../tool-settings-store'),
  typeof import('./ShapeOptions'),
];
let mods: Modules;
let root: Root | null = null;
let container: HTMLElement;

beforeAll(async () => {
  // jsdom has no ResizeObserver; the colour picker in the popover watches its own size.
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  mods = await Promise.all([
    import('react'),
    import('react-dom/client'),
    import('../../tool-settings-store'),
    import('./ShapeOptions'),
  ]);
}, 60_000);

afterEach(() => {
  mods[0].act(() => root?.unmount());
  root = null;
  container?.remove();
  document.body.innerHTML = '';
});

function buttons(): HTMLButtonElement[] {
  return [...document.querySelectorAll<HTMLButtonElement>('button')];
}

function named(name: string | RegExp): HTMLButtonElement[] {
  return buttons().filter((b) => {
    const label = b.getAttribute('aria-label') ?? b.textContent ?? '';
    return typeof name === 'string' ? label === name : name.test(label);
  });
}

describe('ShapeOptions', () => {
  it('Shape Fill and Stroke swatches have distinct names', () => {
    const [{ act, createElement }, { createRoot }, { useToolSettingsStore }, { ShapeOptions }] = mods;
    const settings = useToolSettingsStore.getState();
    settings.setShapeSetting('fillColor', null);
    settings.setShapeSetting('strokeColor', null);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root!.render(createElement(ShapeOptions)));

    act(() => named('Add fill color')[0]!.click());
    act(() => named('Add stroke color')[0]!.click());

    expect(named(/^Fill color: rgb\(\d+, \d+, \d+\)$/)).toHaveLength(1);
    expect(named('Stroke color: rgb(0, 0, 0)')).toHaveLength(1);
    expect(named(/^Color:/)).toHaveLength(0);

    // The named Stroke swatch opens the stroke's picker, with its Remove button.
    expect(named('Remove stroke')).toHaveLength(1);
    act(() => named(/^Stroke color:/)[0]!.click());
    expect(named('Remove stroke')).toHaveLength(0);
    act(() => named(/^Stroke color:/)[0]!.click());
    expect(named('Remove stroke')).toHaveLength(1);
  });
});
