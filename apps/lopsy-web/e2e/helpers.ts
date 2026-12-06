import { expect, type Locator, type Page } from '@playwright/test';
import { installSettledWaits } from './parity';

// ---------------------------------------------------------------------------
// Store access — typed wrapper to avoid repeating the cast boilerplate
// ---------------------------------------------------------------------------

type StoreShape = Record<string, unknown>;

/**
 * Run a callback against the editor store inside the browser context.
 * The callback receives `getState()` and can return a serialisable value.
 */
export async function withEditorStore<T>(
  page: Page,
  fn: (state: StoreShape) => T,
): Promise<Awaited<T>> {
  return page.evaluate((fnStr) => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => Record<string, unknown>;
    };
    const state = store.getState();
    // eslint-disable-next-line no-eval
    return (new Function('state', `return (${fnStr})(state)`))(state);
  }, fn.toString()) as Promise<Awaited<T>>;
}

// ---------------------------------------------------------------------------
// Waiting — for the condition a fixed sleep stood in for
// ---------------------------------------------------------------------------

/**
 * How long a wait for something the app does at once (a store update, a
 * rendered frame, a readback) may take before the test fails. Long enough
 * for a loaded CI machine, short enough that a hang fails well inside the
 * test timeout.
 */
export const SETTLE_TIMEOUT_MS = 30_000;

/**
 * Wait until `condition` is true in the page, checked now and then on each
 * animation frame, and fail after `timeout` ms with a message that says
 * `what` was awaited. Resolves to the condition's value. The condition runs
 * in the page: pass anything it needs from the test as `arg`.
 */
export async function waitForCondition<Arg, R>(
  page: Page,
  what: string,
  condition: (arg: Arg) => R,
  arg?: Arg,
  timeout = SETTLE_TIMEOUT_MS,
): Promise<R> {
  try {
    // Playwright types the page-side argument as its serialised form.
    const inPage = condition as unknown as (serialised: unknown) => R;
    const handle = await page.waitForFunction(inPage, arg as unknown, { timeout, polling: 'raf' });
    return (await handle.jsonValue()) as R;
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new Error(`Timed out after ${timeout} ms waiting for ${what}`, { cause: error });
    }
    throw error;
  }
}

/**
 * Wait until the engine has caught up with everything asked of it so far:
 * it has started, no GPU readback is out (a bucket fill, a crop or a
 * thumbnail that follows one has not happened until it answers, on WebGL
 * for a few reads and on wgpu for all of them), and the render loop has had
 * a pass since, so every change made before the call is on the canvas. This
 * is what the short sleeps after an action stood in for: use it where a spec
 * acts and then looks (a screenshot, a composite read, the DOM the change
 * re-renders). It does not wait for a press to be released, so it works mid-drag.
 */
export async function settled(page: Page, timeout = SETTLE_TIMEOUT_MS): Promise<void> {
  await page.evaluate(async (timeoutMs) => {
    const w = window as unknown as { __parkedReadbacks?: () => number; __engineStarted?: () => Promise<unknown> };
    const frame = (): Promise<unknown> => new Promise((resolve) => requestAnimationFrame(resolve));
    await w.__engineStarted?.();
    // The render loop runs on animation frames, and a frame's callbacks run in
    // the order they were asked for: the loop asked for this frame before we did.
    await frame();
    const parked = w.__parkedReadbacks;
    if (!parked || parked() === 0) return;
    const deadline = performance.now() + timeoutMs;
    // What a readback's answer sets off may read back in turn.
    while (parked() > 0) {
      if (performance.now() > deadline) {
        throw new Error(`settled: a GPU readback was still out after ${timeoutMs} ms`);
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    await frame();
  }, timeout);
}

/**
 * Wait until the press the spec just released has finished on the canvas:
 * the pointer-up has been handled (the UI store no longer counts a press as
 * under way) and no readback the release waits on is out (on wgpu a Move
 * drag finishes only once the read its press asked for answers).
 */
export async function waitForReleaseHandled(page: Page, what = 'the canvas press to be released'): Promise<void> {
  await waitForCondition(page, `${what} (uiStore.isInteracting false, no GPU readback out)`, () => {
    const w = window as unknown as {
      __uiStore?: { getState: () => { isInteracting: boolean } };
      __parkedReadbacks?: () => number;
    };
    return w.__uiStore?.getState().isInteracting === false && (w.__parkedReadbacks?.() ?? 0) === 0;
  });
}

/**
 * After a click or drag on the canvas, before the spec looks: the release
 * handled (`waitForReleaseHandled`), then drawn (`settled`).
 */
export async function gestureSettled(page: Page, what?: string): Promise<void> {
  await waitForReleaseHandled(page, what);
  await settled(page);
}

/**
 * After a Text-tool click that opens a text box: the box is open and its
 * hidden input has focus, so what the spec types lands in the layer.
 */
export async function waitForTextInput(page: Page): Promise<void> {
  await waitForCondition(page, 'the text box to open with its input focused (uiStore.textEditing set, "Text input" focused)', () => {
    const w = window as unknown as { __uiStore: { getState: () => { textEditing: unknown } } };
    return w.__uiStore.getState().textEditing !== null
      && document.activeElement?.getAttribute('aria-label') === 'Text input';
  });
}

/**
 * Press a paste key (`key`, e.g. `Control+KeyV`) and wait for the paste to
 * land: it reads the system clipboard asynchronously and then adds the
 * pasted layer.
 */
export async function pasteAndWait(page: Page, key: string): Promise<void> {
  const before = await page.evaluate(() => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { layers: unknown[] } };
    };
    return store.getState().document.layers.length;
  });
  await page.keyboard.press(key);
  await waitForCondition(page, `${key} to paste a new layer`, (count) => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { layers: unknown[] } };
    };
    return store.getState().document.layers.length > count;
  }, before);
  await settled(page);
}

/** After committing a text edit (Shift+Enter, Escape, a tool key): the box closed, then drawn. */
export async function waitForTextCommitted(page: Page): Promise<void> {
  await waitForCondition(page, 'the text edit to commit (uiStore.textEditing back to null)', () => {
    const w = window as unknown as { __uiStore: { getState: () => { textEditing: unknown } } };
    return w.__uiStore.getState().textEditing === null;
  });
  await settled(page);
}

// ---------------------------------------------------------------------------
// GPU detection — for benchmarks that only mean something on real hardware
// ---------------------------------------------------------------------------

/**
 * The unmasked WebGL2 renderer string of the browser the page runs in, e.g.
 * `ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Max, ...)`. Returns `null`
 * when the browser cannot create a WebGL2 context at all.
 *
 * Reads a throwaway context, so it works before any document exists.
 */
export async function getWebGLRenderer(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return null;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'unknown';
  });
}

/** True when the renderer string names a CPU rasterizer rather than a GPU. */
export function isSoftwareRenderer(renderer: string): boolean {
  return /SwiftShader|llvmpipe|softpipe/i.test(renderer);
}

// ---------------------------------------------------------------------------
// Document lifecycle
// ---------------------------------------------------------------------------

export async function createDocument(page: Page, width = 400, height = 300, transparent = false): Promise<void> {
  await page.evaluate(
    ({ w, h, t }) => {
      const store = (window as unknown as Record<string, unknown>).__editorStore as {
        getState: () => { createDocument: (w: number, h: number, t: boolean) => void };
      };
      store.getState().createDocument(w, h, t);
    },
    { w: width, h: height, t: transparent },
  );
  await waitForCondition(page, `the ${width}x${height} document to open and render its first frame (a layer and the New Document history entry)`, () => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { layers: unknown[] }; undoStack: unknown[] };
    } | undefined;
    if (!store) return false;
    const s = store.getState();
    return s.document.layers.length > 0 && s.undoStack.length > 0;
  });
}

export async function waitForStore(page: Page): Promise<void> {
  // Specs that take `test` straight from Playwright get no fixture.
  installSettledWaits(page);
  await waitForCondition(
    page,
    'window.__editorStore: the editor did not boot (is this a dev build, and did the page load?)',
    () => !!(window as unknown as Record<string, unknown>).__editorStore,
  );
}

// ---------------------------------------------------------------------------
// State inspection
// ---------------------------------------------------------------------------

interface EditorSnapshot {
  document: {
    width: number;
    height: number;
    layers: Array<{
      id: string;
      name: string;
      visible: boolean;
      opacity: number;
      x: number;
      y: number;
      width: number;
      height: number;
      effects: {
        dropShadow: { enabled: boolean };
        stroke: { enabled: boolean };
        outerGlow: { enabled: boolean };
        innerGlow: { enabled: boolean };
      };
      mask: { id: string; enabled: boolean } | null;
    }>;
    layerOrder: string[];
    activeLayerId: string;
  };
  undoStackLength: number;
  redoStackLength: number;
}

export async function getEditorState(page: Page): Promise<EditorSnapshot> {
  return page.evaluate(() => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => Record<string, unknown>;
    };
    const state = store.getState();
    const doc = state.document as EditorSnapshot['document'];
    return {
      document: doc,
      undoStackLength: (state.undoStack as unknown[]).length,
      redoStackLength: (state.redoStack as unknown[]).length,
    };
  });
}

export async function getPixelAt(
  page: Page,
  x: number,
  y: number,
  layerId?: string,
): Promise<{ r: number; g: number; b: number; a: number }> {
  return page.evaluate(
    async ({ x, y, lid }) => {
      const store = (window as unknown as Record<string, unknown>).__editorStore as {
        getState: () => {
          document: {
            activeLayerId: string;
            layers: Array<{ id: string; x: number; y: number }>;
          };
        };
      };
      const state = store.getState();
      const id = lid ?? state.document.activeLayerId;
      const layer = state.document.layers.find((l) => l.id === id);
      const lx = layer?.x ?? 0;
      const ly = layer?.y ?? 0;
      const readFn = (window as unknown as Record<string, unknown>).__readLayerPixels as
        (id?: string) => Promise<{ width: number; height: number; pixels: number[] } | null>;
      const result = await readFn(id);
      if (!result || result.width === 0) return { r: 0, g: 0, b: 0, a: 0 };
      // Convert document coords to layer-local coords
      const localX = x - lx;
      const localY = y - ly;
      if (localX < 0 || localX >= result.width || localY < 0 || localY >= result.height) {
        return { r: 0, g: 0, b: 0, a: 0 };
      }
      const idx = (localY * result.width + localX) * 4;
      return {
        r: result.pixels[idx] ?? 0,
        g: result.pixels[idx + 1] ?? 0,
        b: result.pixels[idx + 2] ?? 0,
        a: result.pixels[idx + 3] ?? 0,
      };
    },
    { x, y, lid: layerId ?? null },
  );
}

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

export async function paintRect(
  page: Page,
  x: number,
  y: number,
  w: number,
  h: number,
  color: { r: number; g: number; b: number; a: number },
  layerId?: string,
): Promise<void> {
  await page.evaluate(
    ({ x, y, w, h, color, lid }) => {
      const store = (window as unknown as Record<string, unknown>).__editorStore as {
        getState: () => {
          document: { activeLayerId: string; width: number; height: number; layers: Array<{ id: string; width: number; height: number }> };
          updateLayerPixelData: (id: string, data: ImageData) => void;
          pushHistory: (label?: string) => void;
        };
      };
      const pixelData = (window as unknown as Record<string, unknown>).__pixelData as {
        get: (id: string) => ImageData | undefined;
      };
      const state = store.getState();
      const id = lid ?? state.document.activeLayerId;
      state.pushHistory('Paint');
      const existing = pixelData.get(id);
      const layer = state.document.layers.find((l) => l.id === id);
      const lw = existing?.width ?? layer?.width ?? state.document.width;
      const lh = existing?.height ?? layer?.height ?? state.document.height;
      const data = existing ?? new ImageData(lw, lh);
      for (let py = y; py < y + h; py++) {
        for (let px = x; px < x + w; px++) {
          if (px < 0 || px >= data.width || py < 0 || py >= data.height) continue;
          const idx = (py * data.width + px) * 4;
          data.data[idx] = color.r;
          data.data[idx + 1] = color.g;
          data.data[idx + 2] = color.b;
          data.data[idx + 3] = color.a;
        }
      }
      state.updateLayerPixelData(id, data);
    },
    { x, y, w, h, color, lid: layerId ?? null },
  );
}

export async function paintCircle(
  page: Page,
  cx: number,
  cy: number,
  radius: number,
  color: { r: number; g: number; b: number; a: number },
  layerId?: string,
): Promise<void> {
  await page.evaluate(
    ({ cx, cy, radius, color, lid }) => {
      const store = (window as unknown as Record<string, unknown>).__editorStore as {
        getState: () => {
          document: { activeLayerId: string; width: number; height: number; layers: Array<{ id: string; width: number; height: number }> };
          updateLayerPixelData: (id: string, data: ImageData) => void;
          pushHistory: (label?: string) => void;
        };
      };
      const pixelData = (window as unknown as Record<string, unknown>).__pixelData as {
        get: (id: string) => ImageData | undefined;
      };
      const state = store.getState();
      const id = lid ?? state.document.activeLayerId;
      state.pushHistory('Paint Circle');
      const existing = pixelData.get(id);
      const layer = state.document.layers.find((l) => l.id === id);
      const lw = existing?.width ?? layer?.width ?? state.document.width;
      const lh = existing?.height ?? layer?.height ?? state.document.height;
      const data = existing ?? new ImageData(lw, lh);
      for (let y = 0; y < data.height; y++) {
        for (let x = 0; x < data.width; x++) {
          const dx = x - cx;
          const dy = y - cy;
          if (dx * dx + dy * dy <= radius * radius) {
            const idx = (y * data.width + x) * 4;
            data.data[idx] = color.r;
            data.data[idx + 1] = color.g;
            data.data[idx + 2] = color.b;
            data.data[idx + 3] = color.a;
          }
        }
      }
      state.updateLayerPixelData(id, data);
    },
    { cx, cy, radius, color, lid: layerId ?? null },
  );
}

export async function addLayer(page: Page): Promise<string> {
  const before = await page.evaluate(() => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { layers: Array<{ id: string }> } };
    };
    return store.getState().document.layers.map((l) => l.id);
  });
  await page.locator('[aria-label="Add Layer"]').click();
  return waitForCondition(page, 'Add Layer to add a layer and make it the active one', (existing) => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { activeLayerId: string | null; layers: Array<{ id: string }> } };
    };
    const { activeLayerId, layers } = store.getState().document;
    const isNew = !!activeLayerId && !existing.includes(activeLayerId) && layers.some((l) => l.id === activeLayerId);
    return isNew ? activeLayerId : false;
  }, before) as Promise<string>;
}

export async function setActiveLayer(page: Page, layerId: string): Promise<void> {
  const locator = page.locator(`[data-layer-id="${layerId}"]`);
  await locator.waitFor({ state: 'visible', timeout: 10000 });
  await locator.click();
}

export async function moveLayer(page: Page, layerId: string, x: number, y: number): Promise<void> {
  await page.evaluate(
    ({ id, x, y }) => {
      const store = (window as unknown as Record<string, unknown>).__editorStore as {
        getState: () => {
          pushHistory: (label?: string) => void;
          updateLayerPosition: (id: string, x: number, y: number) => void;
        };
      };
      const state = store.getState();
      state.pushHistory('Move Layer');
      state.updateLayerPosition(id, x, y);
    },
    { id: layerId, x, y },
  );
}

export async function undo(page: Page): Promise<void> {
  await page.keyboard.press('Control+z');
}

export async function redo(page: Page): Promise<void> {
  await page.keyboard.press('Control+Shift+z');
}

// ---------------------------------------------------------------------------
// UI interaction helpers
// ---------------------------------------------------------------------------

const TOOL_SHORTCUTS: Record<string, string> = {
  move: 'v', brush: 'b', pencil: 'n', eraser: 'e', fill: 'g',
  eyedropper: 'i', stamp: 's', dodge: 'o', sponge: 'y', smudge: 'r', spray: 'j',
  'marquee-rect': 'm', lasso: 'l', wand: 'w',
  shape: 'u', text: 't', crop: 'c', path: 'p',
};

export async function selectTool(page: Page, toolId: string): Promise<void> {
  const key = TOOL_SHORTCUTS[toolId];
  if (key) {
    await page.keyboard.press(key);
  } else {
    await page.locator(`[data-tool-id="${toolId}"]`).click();
  }
}

export async function setToolOption(page: Page, label: string, value: number): Promise<void> {
  const input = page.locator(`role=toolbar >> [aria-label="${label} value"]`).first();
  await input.fill(String(value));
  await input.press('Enter');
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
}

export async function openColorPanel(page: Page, expanded = true): Promise<void> {
  const panel = page.locator('section[aria-label="Color"]');
  if (!(await panel.isVisible().catch(() => false))) {
    await page.locator('button[aria-label="Color"]').click();
    await panel.waitFor({ state: 'visible', timeout: 3000 });
  }
  if (expanded) {
    const hexInput = page.locator('[aria-label="Hex color value"]');
    if (!(await hexInput.isVisible().catch(() => false))) {
      await page.locator('button[aria-label="Color panel"]').click();
      await hexInput.waitFor({ state: 'visible', timeout: 3000 });
    }
  }
}

export async function setForegroundColor(page: Page, r: number, g: number, b: number, a?: number): Promise<void> {
  const panelToolbar = page.locator('button[aria-label="Color"]');
  const canUsePanel = await panelToolbar.isVisible({ timeout: 200 }).catch(() => false);

  if (!canUsePanel) {
    await page.evaluate(
      ({ r, g, b, a }) => {
        const store = (window as unknown as Record<string, unknown>).__toolSettingsStore as {
          getState: () => { setForegroundColor: (c: { r: number; g: number; b: number; a: number }) => void };
        };
        store.getState().setForegroundColor({ r, g, b, a: a ?? 1 });
      },
      { r, g, b, a },
    );
    return;
  }

  await openColorPanel(page, true);
  const hex = [r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('');
  const input = page.locator('[aria-label="Hex color value"]');
  if (!(await input.isVisible({ timeout: 200 }).catch(() => false))) {
    const panelBtn = page.locator('button[aria-label="Color panel"][aria-expanded="false"]');
    if (await panelBtn.isVisible({ timeout: 200 }).catch(() => false)) {
      await panelBtn.click();
    }
    await input.waitFor({ state: 'visible', timeout: 2000 });
  }
  await input.fill(hex);
  await input.press('Enter');
  if (a !== undefined && a < 1) {
    const alphaInput = page.locator('[aria-label="A value"]');
    await alphaInput.fill(String(Math.round(a * 100)));
    await alphaInput.press('Enter');
  }
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
}

export async function openBrushModal(page: Page): Promise<void> {
  const dialog = page.locator('[role="dialog"][aria-label="Brushes"]');
  if (!(await dialog.isVisible())) {
    await page.locator('[aria-label="Open brush presets"]').click();
    await dialog.waitFor({ state: 'visible', timeout: SETTLE_TIMEOUT_MS });
  }
}

export async function closeBrushModal(page: Page): Promise<void> {
  const dialog = page.locator('[role="dialog"][aria-label="Brushes"]');
  if (await dialog.isVisible()) {
    await dialog.locator('[aria-label="Close"]').click();
  }
}

export async function setBrushModalOption(page: Page, label: string, value: number): Promise<void> {
  await openBrushModal(page);
  const dialog = page.locator('[role="dialog"][aria-label="Brushes"]');

  const shapeLabels = ['Size', 'Spacing', 'Hardness', 'Opacity', 'Taper'];
  const dynamicsLabels = ['Scatter', 'Size Jitter', 'Hardness Jitter', 'Angle Jitter', 'Opacity Jitter', 'Speed Size'];
  const textureLabels = ['Scale'];

  let tabName: string;
  if (shapeLabels.includes(label)) tabName = 'Shape';
  else if (dynamicsLabels.includes(label)) tabName = 'Dynamics';
  else if (textureLabels.includes(label)) tabName = 'Texture';
  else tabName = 'Shape';

  const tab = dialog.locator(`[role="option"]:has-text("${tabName}")`);
  if (!(await tab.getAttribute('aria-selected'))?.includes('true')) {
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true', { timeout: SETTLE_TIMEOUT_MS });
  }

  const input = dialog.locator(`[aria-label="${label} value"]`);
  await input.fill(String(value));
  await input.press('Enter');
}

export async function setBlendMode(page: Page, mode: string): Promise<void> {
  const select = page.locator('[aria-labelledby="blend-mode-label"]');
  if (!(await select.isVisible())) {
    const activeLayerId = await page.evaluate(() => {
      const store = (window as unknown as Record<string, unknown>).__editorStore as {
        getState: () => { document: { activeLayerId: string } };
      };
      return store.getState().document.activeLayerId;
    });
    const layerRow = page.locator(`[data-layer-id="${activeLayerId}"]`);
    await layerRow.scrollIntoViewIfNeeded();
    await layerRow.locator('button[aria-label*="effects"]').click();
    await select.waitFor({ state: 'visible', timeout: SETTLE_TIMEOUT_MS });
  }
  await select.selectOption(mode);
}

export async function setLayerOpacity(page: Page, layerId: string, percent: number): Promise<void> {
  await setActiveLayer(page, layerId);
  const row = page.locator(`[data-layer-id="${layerId}"]`);
  await row.locator('button[aria-label*="Opacity"]').click();
  const slider = page.locator(`input[type="range"][aria-label*="opacity"]`);
  await slider.waitFor({ state: 'visible', timeout: 3000 });
  await page.evaluate(({ lid, pct }) => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => {
        pushHistory: (label?: string) => void;
        updateLayerOpacity: (id: string, opacity: number) => void;
      };
    };
    const s = store.getState();
    s.pushHistory('Change Opacity');
    s.updateLayerOpacity(lid, pct / 100);
  }, { lid: layerId, pct: percent });
  await page.keyboard.press('Escape');
}

export async function applyFilter(
  page: Page,
  filterName: string,
  params?: Record<string, number>,
): Promise<void> {
  await page.click('text=Filter');
  await page.click(`text=${filterName}`);
  if (params) {
    const modal = page.locator(`h2:has-text("${filterName.replace('...', '')}")`)
      .locator('xpath=ancestor::*[contains(@class,"modal")][1]');
    for (const [label, value] of Object.entries(params)) {
      const slider = modal.locator(`text=${label}`).locator('..').locator('input[type="range"]');
      await slider.fill(String(value));
    }
    await page.locator('button:has-text("Apply")').click();
    await modal.waitFor({ state: 'detached', timeout: SETTLE_TIMEOUT_MS });
  }
  // Apply (or a filter without a dialog) runs the filter in the click; a
  // filter with a dialog and no params leaves the dialog open for the caller.
  await settled(page);
}

export async function setAdjustment(page: Page, label: string, value: number): Promise<void> {
  const LABEL_TO_NODE: Record<string, { nodeType: string; key: string }> = {
    Exposure: { nodeType: 'exposure', key: 'exposure' },
    Contrast: { nodeType: 'contrast', key: 'contrast' },
    Highlights: { nodeType: 'highlights-shadows', key: 'highlights' },
    Shadows: { nodeType: 'highlights-shadows', key: 'shadows' },
    Whites: { nodeType: 'highlights-shadows', key: 'whites' },
    Blacks: { nodeType: 'highlights-shadows', key: 'blacks' },
    Saturation: { nodeType: 'saturation', key: 'saturation' },
    Vibrance: { nodeType: 'saturation', key: 'vibrance' },
    Vignette: { nodeType: 'vignette', key: 'vignette' },
  };

  const input = page.locator(`[aria-label="${label} value"]`);
  if (await input.isVisible({ timeout: 500 }).catch(() => false)) {
    await input.fill(String(value));
    await input.press('Enter');
    await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
    return;
  }

  const mapping = LABEL_TO_NODE[label];
  if (!mapping) throw new Error(`Unknown adjustment label: ${label}`);

  const rootGroupId = await page.evaluate(() => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { rootGroupId: string } };
    };
    return store.getState().document.rootGroupId;
  });

  await addAdjustment(page, rootGroupId, mapping.nodeType, { [mapping.key]: value });
}

// ---------------------------------------------------------------------------
// Coordinate projection
// ---------------------------------------------------------------------------

export async function docToScreen(
  page: Page,
  docX: number,
  docY: number,
): Promise<{ x: number; y: number }> {
  return page.evaluate(
    ({ docX, docY }) => {
      const store = (window as unknown as Record<string, unknown>).__editorStore as {
        getState: () => {
          document: { width: number; height: number };
          viewport: { zoom: number; panX: number; panY: number };
        };
      };
      const state = store.getState();
      const container = document.querySelector('[data-testid="canvas-container"]');
      if (!container) return { x: 0, y: 0 };
      const rect = container.getBoundingClientRect();
      const cx = rect.width / 2;
      const cy = rect.height / 2;
      return {
        x: rect.left + (docX - state.document.width / 2) * state.viewport.zoom + state.viewport.panX + cx,
        y: rect.top + (docY - state.document.height / 2) * state.viewport.zoom + state.viewport.panY + cy,
      };
    },
    { docX, docY },
  );
}

// ---------------------------------------------------------------------------
// Drawing via shape tool (replaces paintRect/paintCircle for UI-driven tests)
// ---------------------------------------------------------------------------

async function saveTool(page: Page): Promise<string> {
  return page.evaluate(() => {
    const store = (window as unknown as Record<string, unknown>).__uiStore as {
      getState: () => { activeTool: string };
    };
    return store.getState().activeTool;
  });
}

export async function drawRect(
  page: Page,
  x: number,
  y: number,
  w: number,
  h: number,
  color: { r: number; g: number; b: number; a?: number },
): Promise<void> {
  const prevTool = await saveTool(page);
  await setForegroundColor(page, color.r, color.g, color.b, color.a);
  await selectTool(page, 'marquee-rect');
  const start = await docToScreen(page, x, y);
  const end = await docToScreen(page, x + w, y + h);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 5 });
  await page.mouse.up();
  await waitForCondition(page, `drawRect: the marquee from (${x}, ${y}) to (${x + w}, ${y + h}) to make a selection`, () => {
    const win = window as unknown as {
      __editorStore: { getState: () => { selection: { active: boolean } } };
      __uiStore: { getState: () => { isInteracting: boolean } };
    };
    return win.__editorStore.getState().selection.active && !win.__uiStore.getState().isInteracting;
  });
  await selectTool(page, 'fill');
  const center = await docToScreen(page, x + w / 2, y + h / 2);
  await page.mouse.click(center.x, center.y);
  await waitForReleaseHandled(page, 'drawRect: the bucket fill click to fill the selection');
  await page.keyboard.press('Control+d');
  await waitForCondition(page, 'drawRect: Ctrl+D to drop the selection', () => {
    const win = window as unknown as { __editorStore: { getState: () => { selection: { active: boolean } } } };
    return !win.__editorStore.getState().selection.active;
  });
  await page.evaluate(async () => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => {
        document: { activeLayerId: string };
        updateLayerPixelData: (id: string, data: ImageData) => void;
      };
    };
    const readFn = (window as unknown as Record<string, unknown>).__readLayerPixels as
      (id?: string) => Promise<{ width: number; height: number; pixels: number[] } | null>;
    const s = store.getState();
    const id = s.document.activeLayerId;
    const gpu = await readFn(id);
    if (gpu && gpu.width > 0) {
      const img = new ImageData(gpu.width, gpu.height);
      for (let i = 0; i < gpu.pixels.length; i++) img.data[i] = gpu.pixels[i]!;
      s.updateLayerPixelData(id, img);
    }
  });
  await selectTool(page, prevTool);
}

export async function drawEllipse(
  page: Page,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color: { r: number; g: number; b: number; a?: number },
): Promise<void> {
  const prevTool = await saveTool(page);
  await setForegroundColor(page, color.r, color.g, color.b, color.a);
  await selectTool(page, 'shape');
  await page.locator('[aria-labelledby="shape-mode-label"]').selectOption('ellipse');
  const start = await docToScreen(page, cx - rx, cy - ry);
  const end = await docToScreen(page, cx + rx, cy + ry);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 5 });
  await page.mouse.up();
  await waitForReleaseHandled(page, 'drawEllipse: the Shape drag to draw the ellipse');
  await page.evaluate(async () => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => {
        document: { activeLayerId: string };
        updateLayerPixelData: (id: string, data: ImageData) => void;
      };
    };
    const readFn = (window as unknown as Record<string, unknown>).__readLayerPixels as
      (id?: string) => Promise<{ width: number; height: number; pixels: number[] } | null>;
    const s = store.getState();
    const id = s.document.activeLayerId;
    const gpu = await readFn(id);
    if (gpu && gpu.width > 0) {
      const img = new ImageData(gpu.width, gpu.height);
      for (let i = 0; i < gpu.pixels.length; i++) img.data[i] = gpu.pixels[i]!;
      s.updateLayerPixelData(id, img);
    }
  });
  await selectTool(page, prevTool);
}

// ---------------------------------------------------------------------------
// Move layer via move tool drag (replaces moveLayer store call)
// ---------------------------------------------------------------------------

export async function moveLayerTo(
  page: Page,
  layerId: string,
  targetX: number,
  targetY: number,
): Promise<void> {
  const current = await page.evaluate((lid) => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => {
        document: {
          layers: Array<{ id: string; x: number; y: number; width: number; height: number }>;
        };
        viewport: { zoom: number };
      };
    };
    const state = store.getState();
    const layer = state.document.layers.find((l) => l.id === lid);
    if (!layer) return { x: 0, y: 0, w: 0, h: 0, zoom: 1 };
    return { x: layer.x, y: layer.y, w: layer.width, h: layer.height, zoom: state.viewport.zoom };
  }, layerId);

  await setActiveLayer(page, layerId);
  await selectTool(page, 'move');

  const centerDocX = current.x + current.w / 2;
  const centerDocY = current.y + current.h / 2;
  const start = await docToScreen(page, centerDocX, centerDocY);

  const dx = (targetX - current.x) * current.zoom;
  const dy = (targetY - current.y) * current.zoom;

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + dx, start.y + dy, { steps: 10 });
  await page.mouse.up();
  await gestureSettled(page, 'moveLayerTo: the Move drag to finish');
}

// ---------------------------------------------------------------------------
// Layer effects via effects panel UI
// ---------------------------------------------------------------------------

export async function openEffectsPanel(page: Page): Promise<void> {
  const drawer = page.getByTestId('effects-drawer');
  if (await drawer.isVisible()) return;

  const { activeId, isGroup } = await page.evaluate(() => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { activeLayerId: string; layers: { id: string; type: string }[] } };
    };
    const doc = store.getState().document;
    const layer = doc.layers.find((l) => l.id === doc.activeLayerId);
    return { activeId: doc.activeLayerId, isGroup: layer?.type === 'group' };
  });
  const row = page.locator(`[data-layer-id="${activeId}"]`);
  await row.locator('button[aria-label*="effects"]').click();
  // Group layers render AdjustmentsPanel (no blend-mode header); raster/text
  // render LayerEffectsPanel which IS keyed by blend-mode-label. Wait for
  // the appropriate sentinel based on which layer type is active.
  if (isGroup) {
    // The adjustments panel shows an "Add Adjustment" button in the footer.
    await page.locator('[aria-label="Add Adjustment"]').waitFor({ state: 'visible', timeout: 5000 });
  } else {
    await page.locator('[aria-labelledby="blend-mode-label"]').waitFor({ state: 'visible', timeout: 5000 });
  }
}

export async function closeEffectsPanel(page: Page): Promise<void> {
  const close = page.locator('[aria-label="Close effects"]');
  if (await close.isVisible()) {
    await close.click();
    await close.waitFor({ state: 'hidden', timeout: SETTLE_TIMEOUT_MS });
  }
}

export async function enableEffect(page: Page, effectName: string): Promise<void> {
  await openEffectsPanel(page);
  const checkbox = page.locator(`[aria-label="Enable ${effectName}"]`);
  await checkbox.waitFor({ state: 'visible', timeout: 5000 });
  if (!(await checkbox.isChecked())) {
    await checkbox.click();
  }
  const row = page.locator(`[role="option"]`).filter({ hasText: effectName });
  await row.click();
  await expect(row).toHaveAttribute('aria-selected', 'true', { timeout: SETTLE_TIMEOUT_MS });
}

export async function configureEffect(
  page: Page,
  effectName: string,
  settings: Record<string, number>,
): Promise<void> {
  await enableEffect(page, effectName);
  // Scope to the effects drawer so labels like "Size" don't collide with
  // identically-named tool-options-bar inputs (brush/eraser also have a
  // "Size" slider with the same aria-label).
  const drawer = page.getByTestId('effects-drawer');
  for (const [label, value] of Object.entries(settings)) {
    const input = drawer.locator(`[aria-label="${label} value"]`);
    await input.waitFor({ state: 'visible', timeout: 3000 });
    await input.fill(String(value));
    await input.press('Enter');
  }
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
}

export async function setEffectColor(
  page: Page,
  ariaLabel: string,
  r: number,
  g: number,
  b: number,
): Promise<void> {
  const hex = '#' + [r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('');
  const input = page.locator(`[aria-label="${ariaLabel}"]`);
  await input.fill(hex);
}

// ---------------------------------------------------------------------------
// Adjustment helpers — interact with AdjustmentsPanel UI
// ---------------------------------------------------------------------------

const ADJUSTMENT_MENU_LABELS: Record<string, string> = {
  exposure: 'Exposure',
  contrast: 'Contrast',
  'highlights-shadows': 'Highlights & Shadows',
  saturation: 'Saturation & Vibrance',
  vignette: 'Vignette',
  curves: 'Curves',
  levels: 'Levels',
  invert: 'Invert',
  'hue-saturation': 'Hue / Saturation',
  'color-balance': 'Color Balance',
  'color-grading': 'Color Grading',
  'black-white': 'Black & White',
  'photo-filter': 'Photo Filter',
  'channel-mixer': 'Channel Mixer',
  'gradient-map': 'Gradient Map',
};

const ADJUSTMENT_SLIDER_LABELS: Record<string, Record<string, string>> = {
  exposure: { exposure: 'Exposure' },
  contrast: { contrast: 'Contrast' },
  'highlights-shadows': {
    highlights: 'Highlights',
    shadows: 'Shadows',
    whites: 'Whites',
    blacks: 'Blacks',
  },
  saturation: { saturation: 'Saturation', vibrance: 'Vibrance' },
  vignette: { vignette: 'Vignette' },
  'hue-saturation': { hue: 'Hue', saturation: 'Saturation', lightness: 'Lightness' },
  'photo-filter': { density: 'Density' },
  'color-grading': {
    hue: 'Hue', saturation: 'Saturation', luminance: 'Luminance',
    blending: 'Blending', balance: 'Balance',
  },
  'black-white': {
    reds: 'Reds', yellows: 'Yellows', greens: 'Greens',
    cyans: 'Cyans', blues: 'Blues', magentas: 'Magentas',
  },
};

async function adjustmentCount(page: Page, groupId: string): Promise<number> {
  return page.evaluate((gid) => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { layers: Array<{ id: string; adjustments?: unknown[] }> } };
    };
    return store.getState().document.layers.find((l) => l.id === gid)?.adjustments?.length ?? 0;
  }, groupId);
}

export async function openGroupEffectsPanel(page: Page, groupId: string): Promise<void> {
  await setActiveLayer(page, groupId);
  const drawer = page.getByTestId('effects-drawer');
  if (await drawer.isVisible()) return;
  const row = page.locator(`[data-layer-id="${groupId}"]`);
  await row.locator('button[aria-label*="effects"]').click();
  await page.locator('[aria-label="Add Adjustment"]').waitFor({ state: 'visible', timeout: 5000 });
}

export async function addAdjustment(
  page: Page,
  groupId: string,
  nodeType: string,
  values?: Record<string, number>,
): Promise<void> {
  await openGroupEffectsPanel(page, groupId);

  const menuLabel = ADJUSTMENT_MENU_LABELS[nodeType];
  if (!menuLabel) throw new Error(`Unknown adjustment type: ${nodeType}`);

  const nodesBefore = await adjustmentCount(page, groupId);
  await page.locator('[aria-label="Add Adjustment"]').click();
  const menuItem = page.getByRole('menuitem', { name: menuLabel, exact: true });
  await menuItem.click({ timeout: 3000 });
  await waitForCondition(page, `the ${menuLabel} adjustment to be added to group ${groupId}`, ({ gid, before }) => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { layers: Array<{ id: string; adjustments?: unknown[] }> } };
    };
    const group = store.getState().document.layers.find((l) => l.id === gid);
    return (group?.adjustments?.length ?? 0) > before;
  }, { gid: groupId, before: nodesBefore });
  // The drawer re-renders with the new node on the next frame.
  await settled(page);

  if (values) {
    const drawer = page.getByTestId('effects-drawer');

    // The newly added node should auto-expand, but click the expand
    // chevron if the sliders aren't visible yet.
    const sliderMap = ADJUSTMENT_SLIDER_LABELS[nodeType];
    const firstLabel = sliderMap ? Object.values(sliderMap)[0] : undefined;
    if (firstLabel) {
      const firstInput = drawer.locator(`[aria-label="${firstLabel} value"]`);
      if (!(await firstInput.isVisible({ timeout: 1000 }).catch(() => false))) {
        const expandBtn = drawer.locator('[aria-label="Expand"]').last();
        if (await expandBtn.isVisible().catch(() => false)) {
          await expandBtn.click();
        }
      }
    }

    for (const [key, val] of Object.entries(values)) {
      const label = sliderMap?.[key] ?? key;
      const input = drawer.locator(`[aria-label="${label} value"]`);
      await input.waitFor({ state: 'visible', timeout: 5000 });
      await input.fill(String(val));
      await input.press('Enter');
    }
    await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  }
}

export async function toggleAdjustmentsEnabled(page: Page, groupId: string): Promise<void> {
  await openGroupEffectsPanel(page, groupId);
  const btn = page.locator('[aria-label="Disable adjustments"], [aria-label="Enable adjustments"]');
  await btn.click();
}

export async function setGroupBlendMode(page: Page, groupId: string, mode: string): Promise<void> {
  // Check if this is a group layer (groups show AdjustmentsPanel with no
  // blend-mode dropdown, so we set the mode via the LayerPanel blend-mode
  // select if visible, or fall back to the store).
  const isGroup = await page.evaluate((gid) => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { layers: Array<{ id: string; type: string }> } };
    };
    return store.getState().document.layers.find((l) => l.id === gid)?.type === 'group';
  }, groupId);

  if (isGroup) {
    // Groups don't have a blend mode dropdown in the effects drawer.
    // The blend mode is a layer property set via the store.
    await page.evaluate(
      ({ gid, m }) => {
        const store = (window as unknown as Record<string, unknown>).__editorStore as {
          getState: () => { updateLayerBlendMode: (id: string, mode: string) => void };
        };
        store.getState().updateLayerBlendMode(gid, m);
      },
      { gid: groupId, m: mode },
    );
    return;
  }

  await setActiveLayer(page, groupId);
  await setBlendMode(page, mode);
}

export async function getRootGroupId(page: Page): Promise<string> {
  return page.evaluate(() => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { rootGroupId: string } };
    };
    return store.getState().document.rootGroupId;
  });
}

/**
 * Assert an element is actually reachable by a real pointer.
 *
 * `toBeVisible()` only checks for a non-empty box and `visibility`, so it
 * passes for an element clipped away by an ancestor's `overflow`. Worse, any
 * Playwright action (`click`, `hover`) first runs `scrollIntoViewIfNeeded`,
 * which scrolls the clipping ancestor and manufactures reachability a user
 * never has — so this must be called BEFORE acting on the element.
 *
 * Use it for anything that escapes its parent: flyouts, popovers, tooltips.
 */
export async function expectPointerReachable(locator: Locator): Promise<void> {
  await expect(locator).toBeVisible();
  // Honours ancestor clip rects, and does not scroll to satisfy itself.
  await expect(locator).toBeInViewport({ ratio: 1 });

  const isHitTarget = await locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    const probes: [number, number][] = [
      [r.left + r.width / 2, r.top + r.height / 2],
      [r.left + 2, r.top + 2],
      [r.right - 2, r.bottom - 2],
    ];
    return probes.every(([x, y]) => {
      const hit = document.elementFromPoint(x, y);
      return !!hit && (hit === el || el.contains(hit));
    });
  });
  expect(isHitTarget, 'element is rendered but not the hit target at its own centre/corners').toBe(true);
}

/**
 * Console errors the app logs when the GPU goes away under it. One pattern:
 * Playwright reads a longer array given to `test.use` as a value with its
 * options.
 */
export const GRAPHICS_LOSS_ERRORS = [
  /\[Lopsy\] WebGL context lost|\[Lopsy\] WebGPU device lost|\[Lopsy GPU\] device lost/,
];

/**
 * Take the GPU away from the engine and let it come back: lose and restore
 * the WebGL context through `WEBGL_lose_context`, or destroy the WebGPU
 * device, which the app answers with a new engine. Resolves once the app
 * has had `settleMs` to rebuild.
 */
export async function loseAndRestoreGraphics(page: Page, settleMs = 1500): Promise<void> {
  await page.evaluate(async () => {
    const w = window as unknown as {
      __wasmBridge: { rendererName: () => string; loseGpuDevice: (engine: unknown) => boolean };
      __engineState: { getEngine: () => unknown };
    };
    if (w.__wasmBridge.rendererName() === 'wgpu') {
      const lost = w.__engineState.getEngine();
      w.__wasmBridge.loseGpuDevice(lost);
      for (let i = 0; i < 400; i++) {
        const engine = w.__engineState.getEngine();
        if (engine && engine !== lost) return;
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error('no engine replaced the one whose device was lost');
    }
    const canvas = document.querySelector('[data-testid="canvas-container"] canvas') as HTMLCanvasElement;
    const ext = canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
    const restored = new Promise<void>((resolve) => {
      canvas.addEventListener('webglcontextrestored', () => resolve(), { once: true });
    });
    ext.loseContext();
    await new Promise((r) => setTimeout(r, 300));
    ext.restoreContext();
    await restored;
  });
  // The rebuild after a restore (layers re-uploaded from the backup) has no
  // signal a spec can wait on, so this stays a sleep.
  await page.waitForTimeout(settleMs);
}

/**
 * Skip a spec file on the wgpu build (`LOPSY_RENDERER=wgpu`) when what it
 * asserts is how the WebGL backend does something: it counts `readPixels`,
 * `texSubImage2D` or `scissor` calls on the WebGL context, which the wgpu
 * build never makes. Call it at the top of the file with why.
 */
export function skipOnWgpu(test: { skip: (condition: boolean, description: string) => void }, why: string): void {
  test.skip(process.env.LOPSY_RENDERER === 'wgpu', `WebGL only: ${why}`);
}
