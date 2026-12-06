/**
 * Document Color Mode
 *
 * Verifies the Image > Mode submenu, the status-bar mode badge, the destructive
 * per-mode pixel bake and its undo, paint-time color snapping, per-mode
 * adjustment gating, and save/load persistence of the mode.
 */
import { test, expect, type Page } from './fixtures';
import {
  createDocument,
  settled,
  waitForStore,
  drawRect,
  undo,
  getEditorState,
  getRootGroupId,
  openGroupEffectsPanel,
  addLayer,
  openColorPanel,
  expectPointerReachable,
  configureEffect,
  setEffectColor,
  closeEffectsPanel,
  addAdjustment,
  setBlendMode,
} from './helpers';

interface PixelSnap {
  width: number;
  height: number;
  pixels: number[];
}

/** Read one composited pixel at a document coordinate (buffer is bottom-up). */
async function readCompositedAtDoc(
  page: Page,
  docX: number,
  docY: number,
): Promise<{ r: number; g: number; b: number; a: number }> {
  return page.evaluate(async ({ x, y }) => {
    const readFn = (window as unknown as Record<string, unknown>).__readCompositedPixels as
      () => Promise<PixelSnap | null>;
    const result = await readFn();
    if (!result) return { r: 0, g: 0, b: 0, a: 0 };
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => {
        document: { width: number; height: number };
        viewport: { zoom: number; panX: number; panY: number };
      };
    };
    const state = store.getState();
    const sx = Math.round(
      (x - state.document.width / 2) * state.viewport.zoom + state.viewport.panX + result.width / 2,
    );
    const sy = Math.round(
      (y - state.document.height / 2) * state.viewport.zoom + state.viewport.panY + result.height / 2,
    );
    if (sx < 0 || sx >= result.width || sy < 0 || sy >= result.height) {
      return { r: 0, g: 0, b: 0, a: 0 };
    }
    const flippedY = result.height - 1 - sy;
    const idx = (flippedY * result.width + sx) * 4;
    return {
      r: result.pixels[idx] ?? 0,
      g: result.pixels[idx + 1] ?? 0,
      b: result.pixels[idx + 2] ?? 0,
      a: result.pixels[idx + 3] ?? 0,
    };
  }, { x: docX, y: docY });
}

async function openImageModeSubmenu(page: Page): Promise<void> {
  await page.click('nav button:has-text("Image")');
  await expect(page.locator('[role="menu"][aria-label="Image"]')).toBeVisible();
  await page.hover('[role="menuitem"]:has-text("Mode")');

  // The flyout must be reachable, not merely mounted — it previously rendered
  // outside the dropdown's scroll box, invisible to a user but clickable by
  // Playwright, which scrolls the clipper before every action.
  const submenu = page.locator('[role="menu"][aria-label="Mode"]');
  await expectPointerReachable(submenu);
  await expectPointerReachable(submenu.locator('[role="menuitem"]:has-text("RGB Color")'));
}

async function selectColorMode(page: Page, label: string): Promise<void> {
  await openImageModeSubmenu(page);
  const item = page.locator(`[role="menu"][aria-label="Mode"] [role="menuitem"]:has-text("${label}")`);
  await expectPointerReachable(item);
  // Raw mouse rather than locator.click(): the latter would scroll a clipping
  // ancestor into place and hide exactly the regression this guards.
  const box = await item.boundingBox();
  if (!box) throw new Error(`Mode item "${label}" has no box`);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.up();
}

/** Drive Image > Mode > Indexed Color... through its conversion dialog. */
async function convertToIndexed(page: Page, colors: number, dither = false): Promise<void> {
  await selectColorMode(page, 'Indexed Color');
  const dialog = page.locator('[role="dialog"][aria-label="Indexed Color"]');
  await expect(dialog).toBeVisible();
  await dialog.locator('#indexed-colors').fill(String(colors));
  if (dither) await dialog.locator('input[type="checkbox"]').check();
  await dialog.locator('button:has-text("Convert")').click();
  await expect(dialog).toHaveCount(0);
}

async function getColorMode(page: Page): Promise<string> {
  const state = await getEditorState(page);
  return (state.document as { colorMode: string }).colorMode;
}

test.describe('Document color mode', () => {
  test('Image > Mode lists all modes with RGB checked by default', async ({ page }) => {
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 200, 200, false);
    await page.waitForSelector('[data-testid="canvas-container"]');

    await openImageModeSubmenu(page);

    for (const label of ['RGB Color', 'Grayscale', 'Indexed Color', 'CMYK Color', 'Lab Color']) {
      await expect(page.locator(`[role="menuitem"]:has-text("${label}")`)).toBeVisible();
    }

    // RGB is the active mode → its item carries the checkmark; the others don't.
    await expect(page.locator('[role="menuitem"]:has-text("RGB Color")')).toContainText('✓');
    await expect(page.locator('[role="menuitem"]:has-text("Grayscale")')).not.toContainText('✓');
  });

  test('converting to Grayscale updates the store + status bar, and undo reverts', async ({ page }) => {
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 200, 200, false);
    await page.waitForSelector('[data-testid="canvas-container"]');

    expect(await getColorMode(page)).toBe('rgb');
    // RGB shows no dedicated mode badge.
    await expect(page.locator('[aria-label="Status bar"]')).not.toContainText('Grayscale');

    await selectColorMode(page, 'Grayscale');

    expect(await getColorMode(page)).toBe('grayscale');
    await expect(page.locator('[aria-label="Status bar"]')).toContainText('Grayscale');

    // The checkmark now follows the active mode.
    await openImageModeSubmenu(page);
    await expect(page.locator('[role="menuitem"]:has-text("Grayscale")')).toContainText('✓');
    await page.keyboard.press('Escape');

    await undo(page);
    expect(await getColorMode(page)).toBe('rgb');
    await expect(page.locator('[aria-label="Status bar"]')).not.toContainText('Grayscale');
  });

  test('converting to Grayscale bakes layer pixels to neutral, and undo restores color', async ({ page }) => {
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 200, 200, false);
    await page.waitForSelector('[data-testid="canvas-container"]');

    // Pure red at doc (80, 80): Rec.709 luma → 0.2126*255 ≈ 54 on all channels.
    await drawRect(page, 40, 40, 80, 80, { r: 255, g: 0, b: 0 });
    const before = await readCompositedAtDoc(page, 80, 80);
    expect(before.r).toBeGreaterThan(200);
    expect(before.g).toBeLessThan(60);

    await selectColorMode(page, 'Grayscale');

    const after = await readCompositedAtDoc(page, 80, 80);
    expect(Math.abs(after.r - after.g)).toBeLessThanOrEqual(2);
    expect(Math.abs(after.g - after.b)).toBeLessThanOrEqual(2);
    expect(Math.abs(after.r - 54)).toBeLessThanOrEqual(4);

    await undo(page);
    const restored = await readCompositedAtDoc(page, 80, 80);
    expect(restored.r).toBeGreaterThan(200);
    expect(restored.g).toBeLessThan(60);
  });

  test('Grayscale leaves layers with coloured effects in place (#1367)', async ({ page }) => {
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 800, 600, false);
    await page.waitForSelector('[data-testid="canvas-container"]');

    // A red box at (300, 200)–(500, 350) with a non-grey Stroke. The layer is
    // cropped to its content, so its origin is (300, 200), not (0, 0).
    await drawRect(page, 300, 200, 200, 150, { r: 0xd0, g: 0x20, b: 0x20 });
    await configureEffect(page, 'Stroke', { Width: 6 });
    await setEffectColor(page, 'Stroke color', 0xe0, 0xa0, 0x20);
    await closeEffectsPanel(page);

    const layerBefore = await page.evaluate(() => {
      const store = (window as unknown as Record<string, unknown>).__editorStore as {
        getState: () => { document: { activeLayerId: string; layers: { id: string; x: number; y: number }[] } };
      };
      const doc = store.getState().document;
      const l = doc.layers.find((x) => x.id === doc.activeLayerId)!;
      return { x: l.x, y: l.y };
    });
    // Firefox truncates pointer coordinates to whole CSS pixels, so the
    // marquee can land a doc pixel short of (300, 200).
    expect(Math.abs(layerBefore.x - 300)).toBeLessThanOrEqual(1);
    expect(Math.abs(layerBefore.y - 200)).toBeLessThanOrEqual(1);

    await selectColorMode(page, 'Grayscale');

    // The box stays put, just grey: Rec.709 luma of #D02020 ≈ 69.
    const inside = await readCompositedAtDoc(page, 400, 275);
    expect(Math.abs(inside.r - 69)).toBeLessThanOrEqual(6);
    expect(Math.abs(inside.r - inside.b)).toBeLessThanOrEqual(2);
    // Before the fix the content was drawn at 2× its offset — top-left at
    // (600, 400) — leaving white here and a grey box at (650, 450).
    const doubled = await readCompositedAtDoc(page, 650, 450);
    expect(Math.min(doubled.r, doubled.g, doubled.b)).toBeGreaterThan(245);
    // The stroke ring just outside the box's left edge is still there.
    const stroke = await readCompositedAtDoc(page, layerBefore.x - 3, 275);
    expect(stroke.r).toBeLessThan(245);
    expect(Math.abs(stroke.r - stroke.b)).toBeLessThanOrEqual(2);
  });

  test('painting in Grayscale snaps the color even when a chromatic hex is typed', async ({ page }) => {
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 200, 200, false);
    await page.waitForSelector('[data-testid="canvas-container"]');

    await selectColorMode(page, 'Grayscale');
    // drawRect types a hex into the color panel — grayscale must clamp it.
    await drawRect(page, 40, 40, 80, 80, { r: 0, g: 0, b: 255 });

    const px = await readCompositedAtDoc(page, 80, 80);
    expect(Math.abs(px.r - px.g)).toBeLessThanOrEqual(2);
    expect(Math.abs(px.g - px.b)).toBeLessThanOrEqual(2);
    // Pure blue's luma is ~18 — a non-snapped blue would read b≈255.
    expect(px.b).toBeLessThan(60);
  });

  test('RGB offers chroma adjustments in the Add menu', async ({ page }) => {
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 200, 200, false);
    await page.waitForSelector('[data-testid="canvas-container"]');

    await openGroupEffectsPanel(page, await getRootGroupId(page));
    await page.locator('[aria-label="Add Adjustment"]').click();

    await expect(page.locator('[role="menuitem"]:has-text("Hue")')).toBeVisible();
    await expect(page.locator('[role="menuitem"]:has-text("Color Balance")')).toBeVisible();
    await expect(page.locator('[role="menuitem"]:has-text("Exposure")')).toBeVisible();
  });

  test('Grayscale hides chroma adjustments but keeps luminance ones', async ({ page }) => {
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 200, 200, false);
    await page.waitForSelector('[data-testid="canvas-container"]');

    await selectColorMode(page, 'Grayscale');

    await openGroupEffectsPanel(page, await getRootGroupId(page));
    await page.locator('[aria-label="Add Adjustment"]').click();

    await expect(page.locator('[role="menuitem"]:has-text("Exposure")')).toBeVisible();
    await expect(page.locator('[role="menuitem"]:has-text("Hue")')).toHaveCount(0);
    await expect(page.locator('[role="menuitem"]:has-text("Color Balance")')).toHaveCount(0);
    await expect(page.locator('[role="menuitem"]:has-text("Channel Mixer")')).toHaveCount(0);
  });

  test('color mode survives a save/load round-trip', async ({ page, allowConsoleErrors }) => {
    (allowConsoleErrors as RegExp[]).push(/403|404|Failed to load resource|WebSocket connection/);
    test.setTimeout(120_000);

    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 120, 120, false);
    await page.waitForSelector('[data-testid="canvas-container"]');

    await selectColorMode(page, 'Grayscale');
    expect(await getColorMode(page)).toBe('grayscale');

    const downloadPromise = page.waitForEvent('download');
    await page.evaluate(async () => {
      const saveFn = (window as unknown as Record<string, unknown>).__saveProject as () => Promise<void>;
      await saveFn();
    });
    const download = await downloadPromise;
    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    const lopsyBase64 = Buffer.concat(chunks).toString('base64');

    await page.reload();
    await waitForStore(page);
    await page.waitForSelector('h2:has-text("New Document")', { timeout: 15_000 });

    await page.evaluate(async (b64) => {
      const binary = atob(b64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const file = new File([bytes], 'color-mode.lopsy', { type: 'application/octet-stream' });
      const loadFn = (window as unknown as Record<string, unknown>).__loadProject as (f: File) => Promise<void>;
      await loadFn(file);
    }, lopsyBase64);

    await page.waitForSelector('[data-testid="canvas-container"]', { timeout: 20_000 });
    await page.waitForTimeout(400);

    expect(await getColorMode(page)).toBe('grayscale');
    await expect(page.locator('[aria-label="Status bar"]')).toContainText('Grayscale');
  });

  test('Indexed conversion flattens, builds a palette, and constrains painting to it', async ({ page }) => {
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 200, 200, false);
    await page.waitForSelector('[data-testid="canvas-container"]');

    await drawRect(page, 20, 20, 60, 60, { r: 255, g: 0, b: 0 });
    await drawRect(page, 110, 20, 60, 60, { r: 0, g: 0, b: 255 });

    await convertToIndexed(page, 4);

    const state = await getEditorState(page);
    const doc = state.document as { colorMode: string; indexedPalette?: unknown[] };
    expect(doc.colorMode).toBe('indexed');
    expect(doc.indexedPalette?.length).toBeGreaterThan(0);
    expect(doc.indexedPalette?.length).toBeLessThanOrEqual(4);

    // Flattened to a single pixel layer (plus the root group).
    const rasterCount = (state.document as { layers: { type: string }[] }).layers
      .filter((l) => l.type !== 'group').length;
    expect(rasterCount).toBe(1);

    // Every composited pixel now comes from the palette.
    const palette = (doc.indexedPalette ?? []) as { r: number; g: number; b: number }[];
    for (const [x, y] of [[50, 50], [140, 50], [180, 180]] as const) {
      const px = await readCompositedAtDoc(page, x, y);
      const hit = palette.some((p) => Math.abs(p.r - px.r) <= 2 && Math.abs(p.g - px.g) <= 2 && Math.abs(p.b - px.b) <= 2);
      expect(hit, `pixel (${x},${y}) rgb(${px.r},${px.g},${px.b}) is not a palette color`).toBe(true);
    }

    await expect(page.getByTestId('indexed-palette')).toBeVisible();
  });

  test('Indexed conversion keeps every colour of an image with no more colours than the palette (#1375)', async ({ page }) => {
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 600, 300, false);
    await page.waitForSelector('[data-testid="canvas-container"]');

    // White canvas (~99% of pixels) plus seven small solid swatches: 8 colours.
    const swatches = [
      { r: 255, g: 0, b: 0 },
      { r: 0, g: 255, b: 0 },
      { r: 0, g: 0, b: 255 },
      { r: 255, g: 255, b: 0 },
      { r: 0, g: 255, b: 255 },
      { r: 255, g: 0, b: 255 },
      { r: 0, g: 0, b: 0 },
    ];
    for (const [i, color] of swatches.entries()) {
      await drawRect(page, 40 + i * 75, 120, 30, 30, color);
    }
    await page.keyboard.press('Control+d');

    await convertToIndexed(page, 8);

    const state = await getEditorState(page);
    const palette = ((state.document as { indexedPalette?: unknown[] }).indexedPalette ?? []) as
      { r: number; g: number; b: number }[];
    // Before the fix five of the eight entries were white and every swatch
    // turned pale pink or pale cyan.
    const keys = palette.map((p) => `${p.r},${p.g},${p.b}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain('255,255,255');
    for (const [i, color] of swatches.entries()) {
      expect(keys).toContain(`${color.r},${color.g},${color.b}`);
      const px = await readCompositedAtDoc(page, 55 + i * 75, 135);
      for (const ch of ['r', 'g', 'b'] as const) {
        expect(Math.abs(px[ch] - color[ch]), `swatch ${i} ${ch}`).toBeLessThanOrEqual(2);
      }
    }
  });

  test('Indexed mode refuses new layers and undo restores the layer stack', async ({ page }) => {
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 120, 120, false);
    await page.waitForSelector('[data-testid="canvas-container"]');

    await addLayer(page);
    const beforeLayers = (await getEditorState(page)).document.layers.length;

    await convertToIndexed(page, 16);
    const flattened = (await getEditorState(page)).document.layers.length;
    expect(flattened).toBeLessThan(beforeLayers);

    // Refused: addLayer would wait for a new active layer that never comes.
    await page.locator('[aria-label="Add Layer"]').click();
    await settled(page);
    expect((await getEditorState(page)).document.layers.length).toBe(flattened);

    // Flatten + convert is a single undo step.
    await undo(page);
    const restored = await getEditorState(page);
    expect((restored.document as { colorMode: string }).colorMode).toBe('rgb');
    expect(restored.document.layers.length).toBe(beforeLayers);
  });

  test('Lab conversion preserves appearance — encoded pixels decode back to the same color', async ({ page }) => {
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 200, 200, false);
    await page.waitForSelector('[data-testid="canvas-container"]');

    await drawRect(page, 40, 40, 80, 80, { r: 200, g: 90, b: 40 });
    const before = await readCompositedAtDoc(page, 80, 80);

    await selectColorMode(page, 'Lab Color');
    expect(await getColorMode(page)).toBe('lab');

    // Lab contains sRGB, so the bake is appearance-preserving. What the screen
    // shows must survive the encode + GLSL decode round trip. 8-bit a/b
    // quantization costs a few units.
    const after = await readCompositedAtDoc(page, 80, 80);
    expect(Math.abs(after.r - before.r)).toBeLessThanOrEqual(6);
    expect(Math.abs(after.g - before.g)).toBeLessThanOrEqual(6);
    expect(Math.abs(after.b - before.b)).toBeLessThanOrEqual(6);

    // The layer texture must now hold encoded Lab rather than sRGB. Sample the
    // most common opaque pixel of the drawn layer: if the texture were still
    // sRGB it would equal what the screen shows.
    const raw = await page.evaluate(async () => {
      const store = (window as unknown as Record<string, unknown>).__editorStore as {
        getState: () => { document: { activeLayerId: string | null } };
      };
      const read = (window as unknown as Record<string, unknown>).__readLayerPixels as
        (id?: string) => Promise<{ width: number; height: number; pixels: number[] }>;
      const result = await read(store.getState().document.activeLayerId ?? undefined);
      const counts = new Map<string, number>();
      for (let i = 0; i < result.pixels.length; i += 4) {
        if ((result.pixels[i + 3] ?? 0) < 250) continue;
        const key = `${result.pixels[i]},${result.pixels[i + 1]},${result.pixels[i + 2]}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      let bestKey = '';
      let bestCount = 0;
      for (const [key, count] of counts) {
        if (count > bestCount) { bestCount = count; bestKey = key; }
      }
      const [r, g, b] = bestKey.split(',').map(Number);
      return { r: r ?? 0, g: g ?? 0, b: b ?? 0, count: bestCount };
    });
    expect(raw.count).toBeGreaterThan(0);
    // Chroma is encoded as an offset from 128, so a/b move off neutral.
    expect(Math.abs(raw.g - 128) + Math.abs(raw.b - 128)).toBeGreaterThan(20);
    // And the stored triple is not the sRGB the screen shows.
    const storedMatchesDisplay =
      Math.abs(raw.r - after.r) <= 4 && Math.abs(raw.g - after.g) <= 4 && Math.abs(raw.b - after.b) <= 4;
    expect(storedMatchesDisplay).toBe(false);

    await undo(page);
    const restored = await readCompositedAtDoc(page, 80, 80);
    expect(Math.abs(restored.r - before.r)).toBeLessThanOrEqual(2);
    expect(Math.abs(restored.g - before.g)).toBeLessThanOrEqual(2);
  });

  test('leaving Lab decodes back to sRGB rather than leaving encoded pixels', async ({ page }) => {
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 150, 150, false);
    await page.waitForSelector('[data-testid="canvas-container"]');

    await drawRect(page, 30, 30, 70, 70, { r: 40, g: 160, b: 210 });
    const before = await readCompositedAtDoc(page, 60, 60);

    await selectColorMode(page, 'Lab Color');
    await selectColorMode(page, 'RGB Color');
    expect(await getColorMode(page)).toBe('rgb');

    const after = await readCompositedAtDoc(page, 60, 60);
    expect(Math.abs(after.r - before.r)).toBeLessThanOrEqual(6);
    expect(Math.abs(after.g - before.g)).toBeLessThanOrEqual(6);
    expect(Math.abs(after.b - before.b)).toBeLessThanOrEqual(6);
  });

  test('Lab mode renders layer effect colors as chosen, not reinterpreted as Lab (#1359)', async ({ page }) => {
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 200, 200, false);
    await page.waitForSelector('[data-testid="canvas-container"]');

    // Grey box (60..140) with a 6 px black outside stroke (54..60) under a
    // white Color Overlay.
    await drawRect(page, 60, 60, 80, 80, { r: 128, g: 128, b: 128 });
    await configureEffect(page, 'Stroke', { Width: 6 });
    await setEffectColor(page, 'Stroke color', 0, 0, 0);
    await page.locator('[aria-label="Stroke position: outside"]').click();
    await configureEffect(page, 'Color Overlay', {});
    await setEffectColor(page, 'Overlay color', 255, 255, 255);
    await closeEffectsPanel(page);

    const strokeBefore = await readCompositedAtDoc(page, 57, 100);
    const overlayBefore = await readCompositedAtDoc(page, 100, 100);
    expect(strokeBefore.r + strokeBefore.g + strokeBefore.b).toBeLessThan(30);
    expect(Math.min(overlayBefore.r, overlayBefore.g, overlayBefore.b)).toBeGreaterThan(245);

    await selectColorMode(page, 'Lab Color');
    expect(await getColorMode(page)).toBe('lab');

    // Before the fix, black decoded as Lab (0, -128, -128) — saturated blue —
    // and white as (100, 127, 127) — orange-red.
    const stroke = await readCompositedAtDoc(page, 57, 100);
    const overlay = await readCompositedAtDoc(page, 100, 100);
    for (const ch of ['r', 'g', 'b'] as const) {
      expect(Math.abs(stroke[ch] - strokeBefore[ch])).toBeLessThanOrEqual(6);
      expect(Math.abs(overlay[ch] - overlayBefore[ch])).toBeLessThanOrEqual(6);
    }
  });

  test('Lab mode root Vignette darkens corners instead of tinting them blue (#1365)', async ({ page }) => {
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 300, 200, false);
    await page.waitForSelector('[data-testid="canvas-container"]');

    // Warm beige over the whole canvas, then a strong root-stack Vignette.
    await drawRect(page, 0, 0, 300, 200, { r: 0xd8, g: 0xb8, b: 0x90 });
    const rootId = await getRootGroupId(page);
    await addAdjustment(page, rootId, 'vignette', { vignette: 80 });
    await addAdjustment(page, rootId, 'exposure', { exposure: -0.5 });
    await closeEffectsPanel(page);

    const centerBefore = await readCompositedAtDoc(page, 150, 100);
    const cornerBefore = await readCompositedAtDoc(page, 5, 5);
    // Darkened corner keeps the warm hue: red above blue.
    expect(cornerBefore.r).toBeLessThan(centerBefore.r - 40);
    expect(cornerBefore.r).toBeGreaterThan(cornerBefore.b);

    await selectColorMode(page, 'Lab Color');
    expect(await getColorMode(page)).toBe('lab');

    const center = await readCompositedAtDoc(page, 150, 100);
    const corner = await readCompositedAtDoc(page, 5, 5);
    for (const ch of ['r', 'g', 'b'] as const) {
      expect(Math.abs(center[ch] - centerBefore[ch])).toBeLessThanOrEqual(8);
      expect(Math.abs(corner[ch] - cornerBefore[ch])).toBeLessThanOrEqual(8);
    }
    expect(corner.r).toBeGreaterThan(corner.b);
  });

  test('Lab mode composites Multiply / Screen layers as in RGB (#1372)', async ({ page }) => {
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 300, 200, false);
    await page.waitForSelector('[data-testid="canvas-container"]');

    // Beige background, a grey Multiply box on the left and a grey Screen
    // box on the right.
    await drawRect(page, 0, 0, 300, 200, { r: 0xd8, g: 0xb8, b: 0x90 });
    await addLayer(page);
    await drawRect(page, 20, 40, 100, 120, { r: 128, g: 128, b: 128 });
    await setBlendMode(page, 'multiply');
    await closeEffectsPanel(page);
    await addLayer(page);
    await drawRect(page, 180, 40, 100, 120, { r: 128, g: 128, b: 128 });
    await setBlendMode(page, 'screen');
    await closeEffectsPanel(page);

    const multiplyBefore = await readCompositedAtDoc(page, 70, 100);
    const screenBefore = await readCompositedAtDoc(page, 230, 100);
    // Multiply darkens and Screen lightens the beige, keeping its warm hue.
    expect(multiplyBefore.r).toBeLessThan(140);
    expect(multiplyBefore.r).toBeGreaterThan(multiplyBefore.b);
    expect(screenBefore.r).toBeGreaterThan(225);
    expect(screenBefore.r).toBeGreaterThan(screenBefore.b);

    await selectColorMode(page, 'Lab Color');
    expect(await getColorMode(page)).toBe('lab');

    // Before the fix the Multiply box turned saturated blue (0,123,186) and
    // the Screen box orange (255,158,54).
    const multiply = await readCompositedAtDoc(page, 70, 100);
    const screen = await readCompositedAtDoc(page, 230, 100);
    for (const ch of ['r', 'g', 'b'] as const) {
      expect(Math.abs(multiply[ch] - multiplyBefore[ch]), `multiply ${ch}`).toBeLessThanOrEqual(6);
      expect(Math.abs(screen[ch] - screenBefore[ch]), `screen ${ch}`).toBeLessThanOrEqual(6);
    }
  });

  test('Lab mode shows L/a/b sliders instead of R/G/B', async ({ page }) => {
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 120, 120, false);
    await page.waitForSelector('[data-testid="canvas-container"]');

    await openColorPanel(page);
    const rgbLabels = await page.locator('[class*="sliders"] span[class*="label"]').allTextContents();
    expect(rgbLabels).toContain('R');

    await selectColorMode(page, 'Lab Color');
    await openColorPanel(page);

    // The conversion finishes when its readbacks do; the sliders follow it.
    await expect(page.locator('[class*="sliders"] span[class*="label"]').first()).toHaveText('L');
    const sliderLabels = await page.locator('[class*="sliders"] span[class*="label"]').allTextContents();
    expect(sliderLabels).toContain('L');
    expect(sliderLabels).toContain('a');
    expect(sliderLabels).toContain('b');
    expect(sliderLabels).not.toContain('R');
    expect(sliderLabels).not.toContain('G');
  });

  test('painting in CMYK keeps the painted color instead of going black', async ({ page }) => {
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 200, 200, false);
    await page.waitForSelector('[data-testid="canvas-container"]');

    await selectColorMode(page, 'CMYK Color');
    expect(await getColorMode(page)).toBe('cmyk');

    // Regression: CMYK once stored black ink in the alpha channel, but the
    // paint pipeline owns alpha — it writes coverage there and premultiplies by
    // it. Every stroke came out solid black with a thin colored fringe.
    await drawRect(page, 40, 40, 90, 90, { r: 220, g: 40, b: 40 });

    const px = await readCompositedAtDoc(page, 85, 85);
    expect(px.r).toBeGreaterThan(180);
    expect(px.g).toBeLessThan(90);
    expect(px.b).toBeLessThan(90);
  });

  test('CMYK keeps its layer stack and round-trips back to RGB unchanged', async ({ page }) => {
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 160, 160, false);
    await page.waitForSelector('[data-testid="canvas-container"]');

    await drawRect(page, 30, 30, 90, 90, { r: 60, g: 140, b: 200 });
    const before = await readCompositedAtDoc(page, 70, 70);

    await selectColorMode(page, 'CMYK Color');

    // Alpha is real alpha again, so layers work exactly as in RGB.
    const layersBefore = (await getEditorState(page)).document.layers.length;
    await addLayer(page);
    expect((await getEditorState(page)).document.layers.length).toBeGreaterThan(layersBefore);

    // The naive ink model is a bijection, so the round trip is lossless.
    await selectColorMode(page, 'RGB Color');
    const after = await readCompositedAtDoc(page, 70, 70);
    expect(Math.abs(after.r - before.r)).toBeLessThanOrEqual(2);
    expect(Math.abs(after.g - before.g)).toBeLessThanOrEqual(2);
    expect(Math.abs(after.b - before.b)).toBeLessThanOrEqual(2);
  });

  test('CMYK mode shows C/M/Y/K sliders', async ({ page }) => {
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 120, 120, false);
    await page.waitForSelector('[data-testid="canvas-container"]');

    await selectColorMode(page, 'CMYK Color');
    await openColorPanel(page);

    // The conversion finishes when its readbacks do; the sliders follow it.
    await expect(page.locator('[class*="sliders"] span[class*="label"]').first()).toHaveText('C');
    const labels = await page.locator('[class*="sliders"] span[class*="label"]').allTextContents();
    expect(labels).toEqual(expect.arrayContaining(['C', 'M', 'Y', 'K']));
    expect(labels).not.toContain('R');
  });

  test('New Document creates a usable canvas in each offered mode', async ({ page }) => {
    // Directly-created non-RGB documents must be written already encoded: the
    // canvas is not mounted yet at creation time, so there is no engine to bake
    // through. Left as literal white, CMYK would open solid black and Lab a
    // saturated orange.
    for (const [label, mode] of [['Lab Color', 'lab'], ['CMYK Color', 'cmyk'], ['Grayscale', 'grayscale']] as const) {
      await page.goto('/');
      await waitForStore(page);
      await page.waitForSelector('h2:has-text("New Document")', { timeout: 15_000 });

      await page.locator('select').filter({ hasText: 'RGB Color' }).selectOption(mode);
      await page.locator('input[type="number"]').first().fill('200');
      await page.locator('input[type="number"]').nth(1).fill('200');
      await page.locator('button:has-text("Create")').click();

      await page.waitForSelector('[data-testid="canvas-container"]', { timeout: 15_000 });
      await page.waitForTimeout(300);

      expect(await getColorMode(page), `${label} mode`).toBe(mode);

      // A blank white canvas must render white, whatever the storage encoding.
      const px = await readCompositedAtDoc(page, 100, 100);
      expect(px.r, `${label} canvas red`).toBeGreaterThan(240);
      expect(px.g, `${label} canvas green`).toBeGreaterThan(240);
      expect(px.b, `${label} canvas blue`).toBeGreaterThan(240);
    }
  });
});
