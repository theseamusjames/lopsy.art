// @vitest-environment jsdom
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import type { Root } from 'react-dom/client';

interface MeasureOptions {
  detail?: { devtools?: { properties?: unknown[] | null } };
}

/**
 * React's development performance track calls `performance.measure` after a
 * component re-renders with changed props, flattening the changed props into
 * `detail.devtools.properties`. Record the largest list it builds.
 */
let largestPropertyList = 0;
let propertyListCount = 0;

function recordMeasure(_name: string, options?: MeasureOptions): void {
  const props = options?.detail?.devtools?.properties;
  if (!Array.isArray(props)) return;
  propertyListCount++;
  largestPropertyList = Math.max(largestPropertyList, props.length);
}

type Modules = [
  typeof import('react'),
  typeof import('react-dom/client'),
  typeof import('../../app/editor-store'),
  typeof import('./LayerPanel'),
];
let mods: Modules;

beforeAll(async () => {
  // React only enables the track when both exist at module load, and
  // Vitest's console has no `timeStamp`.
  const consoleWithTimeStamp = console as Console & { timeStamp?: () => void };
  consoleWithTimeStamp.timeStamp ??= () => {};
  performance.measure = recordMeasure as unknown as typeof performance.measure;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  mods = await Promise.all([
    import('react'),
    import('react-dom/client'),
    import('../../app/editor-store'),
    import('./LayerPanel'),
  ]);
  // Importing the whole panel graph takes well over the default hook
  // timeout when the full suite runs in parallel.
}, 60_000);

let root: Root | null = null;

afterEach(() => {
  const [{ act }] = mods;
  act(() => root?.unmount());
  root = null;
});

describe('LayerPanel', () => {
  it('keeps layer mask bytes out of the props React diffs in development', () => {
    const [{ act, createElement }, { createRoot }, { useEditorStore }, { LayerPanel }] = mods;
    useEditorStore.getState().createDocument(300, 200, false);
    const layerId = useEditorStore.getState().document.activeLayerId!;

    const container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root!.render(createElement(LayerPanel)));
    largestPropertyList = 0;
    propertyListCount = 0;

    act(() => useEditorStore.getState().addLayerMask(layerId));
    const mask = useEditorStore.getState().document.layers.find((l) => l.id === layerId)!.mask!;
    expect(mask.data.length).toBe(300 * 200);
    act(() => useEditorStore.getState().updateLayerMaskData(layerId, new Uint8ClampedArray(mask.data.length)));
    act(() => useEditorStore.getState().renameLayer(layerId, 'Masked'));

    expect(container.querySelector('[aria-label="Edit mask for Masked"]')).not.toBeNull();
    // The rename changes LayerRow's output, so the track did run on these
    // updates. A typed array reachable from a prop is listed index by index —
    // 60,000 entries for this mask; ids and flags keep the list tiny.
    expect(propertyListCount).toBeGreaterThan(0);
    expect(largestPropertyList).toBeLessThan(1000);
  });

  it('Add Mask makes the new mask the edit target', async () => {
    const [{ act, createElement }, { createRoot }, { useEditorStore }, { LayerPanel }] = mods;
    const { useUIStore } = await import('../../app/ui-store');
    // The button runs mask.add, registered by the commands index as the app's entry point does.
    await import('../../commands/mask/mask');
    useEditorStore.getState().createDocument(300, 200, false);
    useUIStore.getState().setMaskEditMode(false);
    const layerName = useEditorStore.getState().document.layers
      .find((l) => l.id === useEditorStore.getState().document.activeLayerId)!.name;

    const container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root!.render(createElement(LayerPanel)));

    const addMask = container.querySelector<HTMLButtonElement>('[aria-label="Add Mask"]')!;
    act(() => addMask.click());

    expect(useUIStore.getState().maskMode).toBe('layerMask');
    const thumb = container.querySelector(`[aria-label="Edit mask for ${layerName}"]`);
    expect(thumb?.getAttribute('aria-pressed')).toBe('true');
  });
});

/**
 * The mask row, the Add Mask button and the effects buttons, through the
 * panel's own controls (moved from e2e/layer-panel.spec.ts; the drawer's
 * place on the page stays there).
 */
describe('LayerPanel mask row and effects buttons', () => {
  type Stores = [typeof import('../../app/editor-store'), typeof import('../../app/ui-store')];
  let stores: Stores;
  let container: HTMLElement;

  beforeAll(async () => {
    // The toolbar buttons run mask.add and layer.add, registered as the app's entry point does.
    await Promise.all([import('../../commands/mask/mask'), import('../../commands/layer/layer')]);
    stores = await Promise.all([import('../../app/editor-store'), import('../../app/ui-store')]);
  }, 60_000);

  function editor() {
    return stores[0].useEditorStore.getState();
  }

  function ui() {
    const state = stores[1].useUIStore.getState();
    return { showEffectsDrawer: state.showEffectsDrawer, maskEditMode: state.maskMode === 'layerMask' };
  }

  function mount(): void {
    const [{ act, createElement }, { createRoot }, , { LayerPanel }] = mods;
    editor().createDocument(400, 300, false);
    stores[1].useUIStore.getState().setMaskEditMode(false);
    stores[1].useUIStore.getState().setShowEffectsDrawer(false);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root!.render(createElement(LayerPanel)));
  }

  function all(selector: string): HTMLElement[] {
    return [...container.querySelectorAll<HTMLElement>(selector)];
  }

  function one(selector: string): HTMLElement {
    const found = all(selector);
    expect(found, selector).toHaveLength(1);
    return found[0]!;
  }

  function last(selector: string): HTMLElement {
    const found = all(selector);
    return found[found.length - 1]!;
  }

  function click(el: HTMLElement): void {
    mods[0].act(() => el.click());
  }

  function layers() {
    return editor().document.layers;
  }

  /** The panel's Add Mask button, on the active layer. */
  function addMask(): void {
    click(one('[aria-label="Add Mask"]'));
  }

  function addLayer(): void {
    click(one('[aria-label="Add Layer"]'));
  }

  afterEach(() => {
    container?.remove();
  });

  describe('Mask Sub-Row', () => {
    it('mask row appears below layer when mask is added', () => {
      mount();
      expect(all('button[title="Delete mask"]')).toHaveLength(0);
      addMask();
      const layerId = editor().document.activeLayerId!;
      const row = one(`[data-layer-id="${layerId}"]`);
      // The mask row follows the layer's own row.
      expect(row.nextElementSibling?.getAttribute('data-mask-layer-id')).toBe(layerId);
      one('button[title="Delete mask"]');
      one('button[title="Convert mask to selection"]');
    });

    it('clicking delete mask button removes the mask', () => {
      mount();
      addMask();
      click(one('button[title="Delete mask"]'));
      expect(layers().find((l) => l.id === editor().document.activeLayerId)!.mask).toBeNull();
      expect(all('button[title="Delete mask"]')).toHaveLength(0);
    });

    it('clicking mask thumbnail enters mask edit mode', () => {
      mount();
      addMask();
      const layerId = editor().document.activeLayerId!;
      // Add Mask enters mask edit mode; clicking the layer row leaves it.
      click(one(`[data-layer-id="${layerId}"]`));
      expect(ui().maskEditMode).toBe(false);
      click(one('[title="Click to edit mask"]'));
      expect(ui().maskEditMode).toBe(true);
    });

    it('clicking mask thumbnail again stays in mask edit mode (not a toggle)', () => {
      mount();
      addMask();
      click(one('[title="Click to edit mask"]'));
      expect(ui().maskEditMode).toBe(true);
      click(one('[title="Click to edit mask"]'));
      expect(ui().maskEditMode).toBe(true);
    });

    it('clicking the layer row exits mask edit mode', () => {
      mount();
      addMask();
      const layerId = editor().document.activeLayerId!;
      click(one('[title="Click to edit mask"]'));
      expect(ui().maskEditMode).toBe(true);
      click(one(`[data-layer-id="${layerId}"]`));
      expect(ui().maskEditMode).toBe(false);
    });

    it('clicking a different layer mask switches edit target to that layer', () => {
      mount();
      addLayer();
      const layer1Id = layers()[0]!.id;
      const layer2Id = layers()[1]!.id;
      click(one(`[data-layer-id="${layer1Id}"]`));
      addMask();
      click(one(`[data-layer-id="${layer2Id}"]`));
      addMask();

      click(one(`[data-mask-layer-id="${layer1Id}"] [title="Click to edit mask"]`));
      expect(ui().maskEditMode).toBe(true);
      expect(editor().document.activeLayerId).toBe(layer1Id);

      click(one(`[data-mask-layer-id="${layer2Id}"] [title="Click to edit mask"]`));
      expect(ui().maskEditMode).toBe(true);
      expect(editor().document.activeLayerId).toBe(layer2Id);
      expect(one(`[data-mask-layer-id="${layer2Id}"] [title="Click to edit mask"]`).getAttribute('aria-pressed')).toBe('true');
      expect(one(`[data-mask-layer-id="${layer1Id}"] [title="Click to edit mask"]`).getAttribute('aria-pressed')).toBe('false');
    });

    it('deleting mask exits mask edit mode', () => {
      mount();
      addMask();
      click(one('[title="Click to edit mask"]'));
      expect(ui().maskEditMode).toBe(true);
      click(one('button[title="Delete mask"]'));
      expect(ui().maskEditMode).toBe(false);
    });

    it('mask row only appears on layers that have masks', () => {
      mount();
      expect(all('[data-layer-id]').length).toBeGreaterThan(1);
      addMask();
      expect(all('button[title="Delete mask"]')).toHaveLength(1);
      expect(all('[data-mask-layer-id]').map((el) => el.getAttribute('data-mask-layer-id'))).toEqual([editor().document.activeLayerId]);
    });
  });

  describe('Add Mask Button', () => {
    it('add mask button is visible when active layer has no mask', () => {
      mount();
      one('[aria-label="Add Mask"]');
    });

    it('clicking add mask button creates a mask on the active layer', () => {
      mount();
      addMask();
      const active = layers().find((l) => l.id === editor().document.activeLayerId)!;
      expect(active.mask).not.toBeNull();
      expect(active.mask!.enabled).toBe(true);
      // The new mask is the edit target.
      expect(ui().maskEditMode).toBe(true);
    });

    it('add mask button is hidden when active layer already has a mask', () => {
      mount();
      addMask();
      expect(all('[aria-label="Add Mask"]')).toHaveLength(0);
    });

    it('add mask button reappears after deleting mask', () => {
      mount();
      addMask();
      expect(all('[aria-label="Add Mask"]')).toHaveLength(0);
      click(one('button[title="Delete mask"]'));
      one('[aria-label="Add Mask"]');
    });
  });

  describe('Layer Effects Button', () => {
    it('effects button exists on each layer row', () => {
      mount();
      // Two layers (Background + Layer 1) = two effects buttons
      expect(all('button[title="Layer effects"]')).toHaveLength(2);
      addLayer();
      expect(all('button[title="Layer effects"]')).toHaveLength(3);
    });

    it('clicking effects button opens the effects drawer', () => {
      mount();
      expect(ui().showEffectsDrawer).toBe(false);
      click(all('button[title="Layer effects"]')[0]!);
      expect(ui().showEffectsDrawer).toBe(true);
    });

    it('clicking effects button selects that layer', () => {
      mount();
      const backgroundLayerId = layers()[0]!.id;
      expect(editor().document.activeLayerId).not.toBe(backgroundLayerId);
      // Rows are listed top layer first: Background's button is the last.
      click(last('button[title="Layer effects"]'));
      expect(editor().document.activeLayerId).toBe(backgroundLayerId);
    });

    it('clicking effects button when drawer is open just selects layer', () => {
      mount();
      addLayer();
      click(all('button[title="Layer effects"]')[0]!);
      expect(ui().showEffectsDrawer).toBe(true);
      click(last('button[title="Layer effects"]'));
      expect(ui().showEffectsDrawer).toBe(true);
      expect(editor().document.activeLayerId).toBe(layers()[0]!.id);
    });
  });
});
