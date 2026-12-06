// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Root } from 'react-dom/client';

/** #1677: the symmetry toggles say their state as aria-pressed (moved from e2e/icon-button-aria-pressed-1677.spec.ts). */
type Modules = [
  typeof import('react'),
  typeof import('react-dom/client'),
  typeof import('../../app/tool-settings-store'),
  typeof import('./SymmetryControls'),
];
let mods: Modules;
let root: Root | null = null;
let container: HTMLElement;

beforeAll(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  mods = await Promise.all([
    import('react'),
    import('react-dom/client'),
    import('../../app/tool-settings-store'),
    import('./SymmetryControls'),
  ]);
}, 60_000);

afterEach(() => {
  mods[0].act(() => root?.unmount());
  root = null;
  container?.remove();
});

describe('SymmetryControls', () => {
  it('Symmetry and Radial Symmetry report aria-pressed as they toggle', () => {
    const [{ act, createElement }, { createRoot }, { useToolSettingsStore }, { SymmetryControls }] = mods;
    const settings = useToolSettingsStore.getState();
    settings.setSymmetryHorizontal(false);
    settings.setSymmetryVertical(false);
    settings.setSymmetryRadialSegments(0);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root!.render(createElement(SymmetryControls, { showRadial: true })));

    for (const label of ['Symmetry Vertical', 'Symmetry Horizontal', 'Radial Symmetry']) {
      const button = () => container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
      expect(button().getAttribute('aria-pressed'), label).toBe('false');
      act(() => button().click());
      expect(button().getAttribute('aria-pressed'), label).toBe('true');
      act(() => button().click());
      expect(button().getAttribute('aria-pressed'), label).toBe('false');
    }
  });
});
