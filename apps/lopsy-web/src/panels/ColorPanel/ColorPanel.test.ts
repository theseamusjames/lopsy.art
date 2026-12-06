// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Root } from 'react-dom/client';

type Modules = [typeof import('react'), typeof import('react-dom/client'), typeof import('./ColorPanel')];
let mods: Modules;
let root: Root | null = null;
let container: HTMLElement;

beforeAll(async () => {
  // jsdom has no ResizeObserver; the colour picker watches its own size.
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  mods = await Promise.all([import('react'), import('react-dom/client'), import('./ColorPanel')]);
}, 60_000);

afterEach(() => {
  mods[0].act(() => root?.unmount());
  root = null;
  container?.remove();
});

describe('ColorPanel', () => {
  // #1968, moved from e2e/shape-swatch-names-1968.spec.ts.
  it('the Color panel names its foreground and background swatches', () => {
    const [{ act, createElement }, { createRoot }, { ColorPanel }] = mods;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root!.render(createElement(ColorPanel)));
    const names = [...container.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? '');
    expect(names.filter((n) => /^Foreground color: rgb\(\d+, \d+, \d+\)$/.test(n))).toHaveLength(1);
    expect(names.filter((n) => /^Background color: rgb\(\d+, \d+, \d+\)$/.test(n))).toHaveLength(1);
  });
});
