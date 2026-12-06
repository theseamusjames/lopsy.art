// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Root } from 'react-dom/client';

/**
 * The Layer Effects drawer's list, checkboxes and close button (moved from
 * e2e/layer-panel.spec.ts, which keeps the drawer's place on the page).
 */
type Modules = [
  typeof import('react'),
  typeof import('react-dom/client'),
  typeof import('../../app/editor-store'),
  typeof import('../../app/ui-store'),
  typeof import('./LayerEffectsPanel'),
];
let mods: Modules;
const FEATURES = Object.values(
  import.meta.glob('/FEATURES.md', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>,
)[0]!;
let root: Root | null = null;
let container: HTMLElement;

beforeAll(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  mods = await Promise.all([
    import('react'),
    import('react-dom/client'),
    import('../../app/editor-store'),
    import('../../app/ui-store'),
    import('./LayerEffectsPanel'),
  ]);
}, 60_000);

afterEach(() => {
  mods[0].act(() => root?.unmount());
  root = null;
  container?.remove();
});

function mount(): void {
  const [{ act, createElement }, { createRoot }, { useEditorStore }, { useUIStore }, { LayerEffectsPanel }] = mods;
  useEditorStore.getState().createDocument(400, 300, false);
  useUIStore.getState().setShowEffectsDrawer(true);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(createElement(LayerEffectsPanel)));
}

function dropShadowEnabled(): boolean {
  const { document: doc } = mods[2].useEditorStore.getState();
  return doc.layers.find((l) => l.id === doc.activeLayerId)!.effects.dropShadow.enabled;
}

function checkbox(label: string): HTMLInputElement {
  const box = container.querySelector<HTMLInputElement>(`input[type="checkbox"][aria-label="Enable ${label}"]`);
  expect(box, label).not.toBeNull();
  return box!;
}

function click(el: HTMLElement): void {
  mods[0].act(() => el.click());
}

describe('Effects Drawer', () => {
  it('effects drawer shows effect list with checkboxes', () => {
    mount();
    expect(container.textContent).toContain('Layer Effects');
    const rows = [...container.querySelectorAll('[role="listbox"][aria-label="Layer effects"] [role="option"]')];
    const labels = rows.map((row) => row.textContent);
    for (const label of ['Drop Shadow', 'Stroke', 'Outer Glow', 'Inner Glow']) {
      expect(labels).toContain(label);
      expect(checkbox(label).checked).toBe(false);
    }
  });

  it('toggling effect checkbox enables and shows form', () => {
    mount();
    click(checkbox('Drop Shadow'));
    expect(checkbox('Drop Shadow').checked).toBe(true);
    expect(container.textContent).toContain('Offset X');
    expect(dropShadowEnabled()).toBe(true);
  });

  it('unchecking effect checkbox disables it', () => {
    mount();
    click(checkbox('Drop Shadow'));
    expect(dropShadowEnabled()).toBe(true);
    click(checkbox('Drop Shadow'));
    expect(dropShadowEnabled()).toBe(false);
    expect(checkbox('Drop Shadow').checked).toBe(false);
  });

  // #1760, moved from e2e/agent-docs-groups-effects-1751-1760.spec.ts.
  it('a layer drawer has Copy effects / Paste effects, and FEATURES.md does not deny them', () => {
    mount();
    const names = [...container.querySelectorAll('button')].map((b) => b.getAttribute('aria-label'));
    expect(names).toContain('Copy effects');
    expect(names).toContain('Paste effects');

    expect(FEATURES).not.toMatch(/no Copy \/ Paste Layer Style/);
    const rasterize = FEATURES.slice(FEATURES.indexOf('Rasterize Layer Style'));
    expect(rasterize).toContain('[Copying and pasting effects](#copying-and-pasting-effects)');
  });

  // #1614, moved from e2e/effects-drawer-close-1614.spec.ts (which keeps the group drawer's).
  it('is named "Close effects" for layer effects', () => {
    mount();
    expect(container.querySelectorAll('button[aria-label="Close effects"]')).toHaveLength(1);
  });

  it('closing effects drawer via X button', () => {
    mount();
    expect(mods[3].useUIStore.getState().showEffectsDrawer).toBe(true);
    click(container.querySelector<HTMLElement>('[aria-label="Close effects"]')!);
    expect(mods[3].useUIStore.getState().showEffectsDrawer).toBe(false);
  });
});
