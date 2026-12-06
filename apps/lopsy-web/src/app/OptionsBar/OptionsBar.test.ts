// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Root } from 'react-dom/client';

/** The seamless pattern's Dim and Wrap options (#349), moved from e2e/seamless-wrap.spec.ts. */
type Modules = [
  typeof import('react'),
  typeof import('react-dom/client'),
  typeof import('../ui-store'),
  typeof import('../editor-store'),
  typeof import('./OptionsBar'),
];
let mods: Modules;
let root: Root | null = null;
let container: HTMLElement;
let defaults: { showSeamlessPattern: boolean; dimSeamlessPattern: boolean; wrapSeamlessPattern: boolean };

beforeAll(async () => {
  // jsdom has no ResizeObserver; some tools' options watch their own size.
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  mods = await Promise.all([
    import('react'),
    import('react-dom/client'),
    import('../ui-store'),
    import('../editor-store'),
    import('./OptionsBar'),
  ]);
  const ui = mods[2].useUIStore.getState();
  defaults = { showSeamlessPattern: ui.showSeamlessPattern, dimSeamlessPattern: ui.dimSeamlessPattern, wrapSeamlessPattern: ui.wrapSeamlessPattern };
}, 60_000);

beforeEach(() => {
  mods[2].useUIStore.setState(defaults);
  mods[3].useEditorStore.getState().createDocument(200, 100, false);
});

afterEach(() => {
  mods[0].act(() => root?.unmount());
  root = null;
  container?.remove();
});

function ui() {
  return mods[2].useUIStore.getState();
}

function mount(): void {
  const [{ act, createElement }, { createRoot }, , , { OptionsBar }] = mods;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(createElement(OptionsBar)));
}

function checkbox(label: string): HTMLInputElement | null {
  const found = [...container.querySelectorAll('label')].find((l) => l.textContent?.trim() === label);
  return found?.querySelector<HTMLInputElement>('input[type="checkbox"]') ?? null;
}

function toggleSeamless(): void {
  mods[0].act(() => ui().toggleSeamlessPattern());
}

describe('Seamless "Wrap" option (#349)', () => {
  it('wrapSeamlessPattern defaults to false and dimSeamlessPattern defaults to true', () => {
    expect(defaults).toEqual({ showSeamlessPattern: false, dimSeamlessPattern: true, wrapSeamlessPattern: false });
  });

  it('Wrap checkbox is hidden when seamless preview is off', () => {
    mount();
    expect(checkbox('Dim pattern')).toBeNull();
    expect(checkbox('Wrap')).toBeNull();
  });

  it('Wrap checkbox appears next to "Dim pattern" when seamless is on', () => {
    mount();
    toggleSeamless();
    const dim = checkbox('Dim pattern');
    const wrap = checkbox('Wrap');
    expect(dim?.checked).toBe(true);
    expect(wrap?.checked).toBe(false);
    // Next to it: Wrap is the control after Dim pattern.
    expect(dim!.closest('label')!.nextElementSibling).toBe(wrap!.closest('label'));
  });

  it('clicking Wrap flips wrapSeamlessPattern in the store; unclicking flips it back', () => {
    mount();
    toggleSeamless();
    mods[0].act(() => checkbox('Wrap')!.click());
    expect(checkbox('Wrap')!.checked).toBe(true);
    expect(ui().wrapSeamlessPattern).toBe(true);
    mods[0].act(() => checkbox('Wrap')!.click());
    expect(checkbox('Wrap')!.checked).toBe(false);
    expect(ui().wrapSeamlessPattern).toBe(false);
  });

  it('turning seamless off hides the Wrap checkbox but preserves its stored value', () => {
    mount();
    toggleSeamless();
    mods[0].act(() => checkbox('Wrap')!.click());
    expect(ui().wrapSeamlessPattern).toBe(true);
    toggleSeamless();
    expect(checkbox('Wrap')).toBeNull();
    expect(ui().wrapSeamlessPattern).toBe(true);
    toggleSeamless();
    expect(checkbox('Wrap')!.checked).toBe(true);
  });
});
