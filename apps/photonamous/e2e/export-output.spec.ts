import { expect, test, type Locator, type Page } from './test';
import { generatedJpeg, importFiles } from './library';
import { chooseExportDestination, exportTab, startExport } from './export-dialog';

/**
 * The Export dialog's controls for what is done to the photo on its way
 * out: output sharpening (in Size), the watermark (its own tab), and the
 * preview's two toggles, 100 % and the gamut warning, which are not
 * choices of the export. What the engine draws for them is checked in
 * export-frame.spec.ts and export-tiles.spec.ts; here, that the controls
 * work, from the keyboard too, set the settings, and are kept (or not)
 * where they should be.
 */

const SETTINGS_KEY = 'photonamous.exportSettings';

async function openLibrary(page: Page, photos: readonly { name: string; hue: number; width?: number; height?: number }[]): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: /This browser/ }).click();
  await expect(page.getByText('Your library is empty')).toBeVisible();
  const files = [];
  for (const photo of photos) files.push({ name: photo.name, buffer: await generatedJpeg(page, photo.hue, photo.width ?? 480, photo.height ?? 320) });
  await importFiles(page, files);
  await page.getByRole('button', { name: /^All photos/ }).click();
  await expect(page.getByRole('gridcell')).toHaveCount(photos.length);
}

async function openExport(page: Page): Promise<Locator> {
  await page.getByRole('gridcell').first().click();
  await page.getByRole('button', { name: /^Export 1/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Export 1 photo' });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** The engine's drawing in the preview, once it has come and no other is on its way. */
async function settled(page: Page): Promise<Locator> {
  const image = page.getByTestId('export-preview-image');
  await expect(page.locator('[data-pending="false"][aria-busy="false"]').filter({ has: image })).toBeVisible({ timeout: 60_000 });
  return image;
}

/** The bytes of the preview's drawing as shown. */
async function previewBytes(image: Locator): Promise<number[]> {
  return image.evaluate(async (img: HTMLImageElement) => Array.from(new Uint8Array(await (await fetch(img.src)).arrayBuffer())));
}

/** Waits for a drawing other than the one at `src`, and gives its address. */
async function nextDrawing(page: Page, src: string | null): Promise<string> {
  const image = page.getByTestId('export-preview-image');
  await expect(image).not.toHaveAttribute('src', src ?? '', { timeout: 60_000 });
  await settled(page);
  return (await image.getAttribute('src')) ?? '';
}

/** The export choices remembered on this device, as the dialog stored them. */
async function remembered(page: Page): Promise<Record<string, unknown> | null> {
  return page.evaluate((key) => {
    const stored = localStorage.getItem(key);
    return stored === null ? null : (JSON.parse(stored) as Record<string, unknown>);
  }, SETTINGS_KEY);
}

test('sharpening is chosen in Size, starts at Standard, and is kept with the last export’s choices', async ({ page }) => {
  test.setTimeout(180_000);
  await openLibrary(page, [{ name: 'alpha.jpg', hue: 40 }]);
  let dialog = await openExport(page);
  await exportTab(page, 'Size');
  const panel = dialog.getByRole('tabpanel', { name: 'Size' });
  const sharpenFor = panel.getByRole('radiogroup', { name: 'Sharpen for' });
  await expect(sharpenFor.getByRole('radio')).toHaveCount(4);
  await expect(sharpenFor.getByRole('radio', { name: 'Off' })).toBeChecked();
  await expect(panel.getByRole('radiogroup', { name: 'Amount' })).toHaveCount(0);
  await expect(panel.getByText('Applied to the file at its exported size. The preview shows it at 100 %.')).toBeVisible();

  // From Off, a kind starts at Standard; another kind keeps the amount.
  await sharpenFor.getByRole('radio', { name: 'Glossy paper' }).check();
  const amount = panel.getByRole('radiogroup', { name: 'Amount' });
  await expect(amount.getByRole('radio', { name: 'Standard' })).toBeChecked();
  await amount.getByRole('radio', { name: 'High' }).check();
  await sharpenFor.getByRole('radio', { name: 'Screen' }).check();
  await expect(amount.getByRole('radio', { name: 'High' })).toBeChecked();
  // By keyboard too: the arrows move through the kinds and choose.
  await sharpenFor.getByRole('radio', { name: 'Screen' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(sharpenFor.getByRole('radio', { name: 'Matte paper' })).toBeChecked();
  await expect(amount.getByRole('radio', { name: 'High' })).toBeChecked();
  // Offered for every file type, HDR ones included.
  await exportTab(page, 'File');
  await dialog.getByRole('radio', { name: 'HDR JPEG (gain map)' }).check();
  await exportTab(page, 'Size');
  await expect(sharpenFor.getByRole('radio', { name: 'Matte paper' })).toBeChecked();
  await exportTab(page, 'File');
  await dialog.getByRole('radio', { name: /^JPEG/ }).check();

  await chooseExportDestination(page, 'download');
  const coming = page.waitForEvent('download', { timeout: 120_000 });
  await startExport(page);
  await (await coming).delete();
  await expect(dialog.getByRole('button', { name: 'Done' })).toBeVisible({ timeout: 120_000 });
  expect((await remembered(page))?.sharpen).toEqual({ for: 'matte', amount: 'high' });
  await dialog.getByRole('button', { name: 'Done' }).click();

  // Opened again, on the last export's choices.
  dialog = await openExport(page);
  await expect(page.getByTestId('export-from-last')).toHaveText('These are your last export’s choices.');
  await exportTab(page, 'Size');
  await expect(sharpenFor.getByRole('radio', { name: 'Matte paper' })).toBeChecked();
  await expect(amount.getByRole('radio', { name: 'High' })).toBeChecked();
  // Off takes the amount away; the defaults are Off.
  await sharpenFor.getByRole('radio', { name: 'Off' }).check();
  await expect(panel.getByRole('radiogroup', { name: 'Amount' })).toHaveCount(0);
  await sharpenFor.getByRole('radio', { name: 'Glossy paper' }).check();
  await dialog.getByRole('button', { name: 'Start from the defaults' }).click();
  await expect(sharpenFor.getByRole('radio', { name: 'Off' })).toBeChecked();
});

test('the watermark tab works from the keyboard, keeps its text for the defaults, and comes back with a preset', async ({ page }) => {
  test.setTimeout(180_000);
  await openLibrary(page, [{ name: 'alpha.jpg', hue: 40 }]);
  const dialog = await openExport(page);
  const tabs = dialog.getByRole('tablist', { name: 'Export choices' }).getByRole('tab');
  await expect(tabs).toHaveText(['File', 'Size', 'Border', 'Watermark', 'Details', 'Save to']);
  // The tab by keyboard: three to the right of File.
  await tabs.first().focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await expect(tabs.nth(3)).toBeFocused();
  await expect(tabs.nth(3)).toHaveAttribute('aria-selected', 'true');
  const panel = dialog.getByRole('tabpanel', { name: 'Watermark' });
  await expect(panel.getByRole('heading', { level: 3 })).toHaveText(['Watermark']);

  // Off: every control but the box is disabled.
  const box = panel.getByRole('checkbox', { name: 'Add a watermark' });
  const text = panel.getByRole('textbox', { name: 'Watermark text' });
  await expect(box).not.toBeChecked();
  await expect(text).toBeDisabled();
  await expect(panel.getByRole('slider', { name: 'Size' })).toBeDisabled();
  await expect(panel.getByRole('slider', { name: 'Opacity' })).toBeDisabled();
  await expect(panel.getByRole('slider', { name: 'Margin' })).toBeDisabled();
  await expect(panel.getByRole('radio', { name: 'Inter' })).toBeDisabled();
  await expect(panel.getByRole('radio', { name: 'White' })).toBeDisabled();
  await expect(panel.getByRole('radio', { name: 'Bottom right' })).toBeDisabled();
  await expect(panel.getByText('The watermark is drawn on the photo, inside any border.')).toBeVisible();

  // Ticked by keyboard; with no text nothing is added, said in one line, and the export is not stopped.
  await box.focus();
  await page.keyboard.press('Space');
  await expect(box).toBeChecked();
  await expect(text).toBeEnabled();
  await expect(text).toHaveAttribute('maxlength', '200');
  await expect(text).toHaveAccessibleDescription('Type the text to add.');
  await expect(dialog.getByRole('button', { name: /^Can’t export yet/ })).toHaveCount(0);
  await text.focus();
  await page.keyboard.type('© Ada Lovelace');
  await expect(panel.getByText('Type the text to add.')).toHaveCount(0);

  // Font and colour: radio groups, the arrows choose.
  await panel.getByRole('radio', { name: 'Inter' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(panel.getByRole('radio', { name: 'Monospace' })).toBeChecked();
  await panel.getByRole('radio', { name: 'White' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(panel.getByRole('radio', { name: 'Black' })).toBeChecked();

  // The sliders take the arrow keys.
  const size = panel.getByRole('slider', { name: 'Size' });
  await expect(size).toHaveAttribute('aria-valuetext', '3 % of the short edge');
  await size.focus();
  await page.keyboard.press('ArrowRight');
  await expect(size).toHaveAttribute('aria-valuetext', '3.5 % of the short edge');
  const opacity = panel.getByRole('slider', { name: 'Opacity' });
  await opacity.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(opacity).toHaveAttribute('aria-valuetext', '69 %');

  // The nine places: one radio group, one Tab stop (the chosen place), the arrows move through them in reading order.
  const places = panel.getByRole('radiogroup', { name: 'Position' });
  const place = (name: string) => places.getByRole('radio', { name, exact: true });
  await expect(places.getByRole('radio')).toHaveCount(9);
  await expect(places.locator('[role="radio"][tabindex="0"]')).toHaveCount(1);
  await expect(place('Bottom right')).toHaveAttribute('aria-checked', 'true');
  await expect(place('Bottom right')).toHaveAttribute('tabindex', '0');
  await place('Bottom right').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(place('Bottom')).toBeFocused();
  await expect(place('Bottom')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowUp');
  await expect(place('Bottom left')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Home');
  await expect(place('Top left')).toHaveAttribute('aria-checked', 'true');
  await expect(place('Top left')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(place('Top')).toHaveAttribute('aria-checked', 'true');
  await expect(place('Top left')).toHaveAttribute('aria-checked', 'false');
  await expect(places.locator('[role="radio"][tabindex="0"]')).toHaveCount(1);
  // End goes to the last; Tab comes back to the place chosen, the group's one stop.
  await page.keyboard.press('End');
  await expect(place('Bottom right')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(place('Bottom right')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(place('Bottom left')).toHaveAttribute('aria-checked', 'true');

  // Turned off, the choices are kept, only disabled.
  await box.uncheck();
  await expect(text).toBeDisabled();
  await expect(text).toHaveValue('© Ada Lovelace');
  await expect(place('Bottom left')).toHaveAttribute('aria-checked', 'true');
  await box.check();

  // Start from the defaults keeps the text, as it keeps Creator and Copyright, with the box off and the rest at the defaults.
  await dialog.getByRole('button', { name: 'Start from the defaults' }).click();
  await expect(dialog.getByRole('button', { name: 'Start from the defaults' })).toHaveCount(0);
  await expect(box).not.toBeChecked();
  await expect(text).toHaveValue('© Ada Lovelace');
  await expect(place('Bottom right')).toHaveAttribute('aria-checked', 'true');
  await expect(panel.getByRole('radio', { name: 'Inter' })).toBeChecked();
  await expect(panel.getByRole('radio', { name: 'White' })).toBeChecked();

  // A preset keeps the watermark: on, its text and its place.
  await box.check();
  await text.fill('© Grace Hopper');
  await place('Top left').click();
  await dialog.getByRole('button', { name: 'Save these settings as a preset' }).click();
  await page.getByRole('textbox', { name: 'Preset name' }).fill('Marked');
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('combobox', { name: 'Export preset' }).locator('option', { hasText: 'Marked' })).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  const again = await openExport(page);
  await exportTab(page, 'Watermark');
  const panelAgain = again.getByRole('tabpanel', { name: 'Watermark' });
  // No export was made: the dialog opens on the defaults, with no watermark.
  await expect(panelAgain.getByRole('checkbox', { name: 'Add a watermark' })).not.toBeChecked();
  await again.getByRole('combobox', { name: 'Export preset' }).selectOption({ label: 'Marked' });
  await expect(panelAgain.getByRole('checkbox', { name: 'Add a watermark' })).toBeChecked();
  await expect(panelAgain.getByRole('textbox', { name: 'Watermark text' })).toHaveValue('© Grace Hopper');
  await expect(panelAgain.getByRole('radiogroup', { name: 'Position' }).getByRole('radio', { name: 'Top left' })).toHaveAttribute('aria-checked', 'true');
});

test('with the watermark on, the preview is drawn again when the text changes, once the typing stands', async ({ page }) => {
  test.setTimeout(180_000);
  await openLibrary(page, [{ name: 'alpha.jpg', hue: 200, width: 960, height: 640 }]);
  const dialog = await openExport(page);
  const image = await settled(page);
  const plain = await image.getAttribute('src');
  const plainBytes = await previewBytes(image);

  // Ticked with no text: nothing is added, so nothing is drawn again.
  await exportTab(page, 'Watermark');
  const panel = dialog.getByRole('tabpanel', { name: 'Watermark' });
  await panel.getByRole('checkbox', { name: 'Add a watermark' }).check();
  await page.waitForTimeout(600);
  await expect(image).toHaveAttribute('src', plain ?? '');

  // Each drawing is counted from here: typing a word draws once it stands, not for each key.
  await image.evaluate((img: HTMLImageElement) => {
    const counted = window as unknown as { drawings: number };
    counted.drawings = 0;
    new MutationObserver(() => counted.drawings++).observe(img, { attributes: true, attributeFilter: ['src'] });
  });
  await panel.getByRole('textbox', { name: 'Watermark text' }).focus();
  await page.keyboard.type('© Photonamous', { delay: 30 });
  const marked = await nextDrawing(page, plain);
  const markedBytes = await previewBytes(image);
  expect(markedBytes).not.toEqual(plainBytes);
  expect(await page.evaluate(() => (window as unknown as { drawings: number }).drawings)).toBeLessThanOrEqual(2);

  // Other text, another drawing.
  await panel.getByRole('textbox', { name: 'Watermark text' }).fill('A much longer line of text');
  await nextDrawing(page, marked);
  expect(await previewBytes(image)).not.toEqual(markedBytes);
});

test('the 100 % toggle shows a part of the photo at the file’s own pixels, and back', async ({ page }) => {
  test.setTimeout(180_000);
  await openLibrary(page, [{ name: 'large.jpg', hue: 120, width: 2400, height: 1600 }]);
  const dialog = await openExport(page);
  const image = await settled(page);
  await expect(image).toHaveAttribute('data-view', 'fit');
  await expect(image).toHaveAttribute('data-file-size', '2400x1600');
  await expect(image).toHaveAttribute('alt', 'Preview of large.jpg');

  const actual = dialog.getByRole('button', { name: 'Show at 100 %' });
  await expect(actual).toHaveAttribute('aria-pressed', 'false');
  await expect(actual).toHaveAttribute('title', 'Show at 100 %');
  const box = await actual.boundingBox();
  expect(box && box.width >= 24 && box.height >= 24).toBe(true);
  await actual.click();
  await expect(actual).toHaveAttribute('aria-pressed', 'true');
  await expect(image).toHaveAttribute('data-view', 'actual', { timeout: 60_000 });
  await settled(page);
  await expect(image).toHaveAttribute('alt', 'Part of large.jpg at full size, 100 %');
  // The file is the same size; what is shown is a part of it, at most the stage, one file pixel to a device pixel.
  await expect(image).toHaveAttribute('data-file-size', '2400x1600');
  const [cropWidth, cropHeight] = ((await image.getAttribute('data-crop')) ?? '').split('x').map(Number);
  expect(cropWidth).toBeGreaterThan(0);
  expect(cropWidth).toBeLessThanOrEqual(1200);
  expect(cropHeight).toBeLessThanOrEqual(1200);
  const shown = await image.evaluate((img: HTMLImageElement) => ({
    width: img.getBoundingClientRect().width * devicePixelRatio,
    natural: img.naturalWidth,
  }));
  expect(shown.natural).toBe(cropWidth);
  expect(Math.abs(shown.width - (cropWidth ?? 0))).toBeLessThanOrEqual(1);
  // The stage does not scroll: what does not fit is cut.
  expect(await image.evaluate((img) => (img.parentElement ? getComputedStyle(img.parentElement).overflow : ''))).toBe('hidden');

  // And back to Fit; the toggle is not remembered.
  await actual.click();
  await expect(actual).toHaveAttribute('aria-pressed', 'false');
  await expect(image).toHaveAttribute('data-view', 'fit', { timeout: 60_000 });
  await expect(image).toHaveAttribute('alt', 'Preview of large.jpg');
  await expect(image).not.toHaveAttribute('data-crop');
  await actual.click();
  await expect(image).toHaveAttribute('data-view', 'actual', { timeout: 60_000 });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await openExport(page);
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Show at 100 %' })).toHaveAttribute('aria-pressed', 'false');
  await expect(await settled(page)).toHaveAttribute('data-view', 'fit');
});

test('the gamut warning is named for the colours chosen, off with its reason for Rec. 2020, and never remembered', async ({ page }) => {
  test.setTimeout(180_000);
  await openLibrary(page, [{ name: 'alpha.jpg', hue: 300 }]);
  const dialog = await openExport(page);
  await settled(page);
  const outsideSrgb = dialog.getByRole('button', { name: 'Show colours outside sRGB' });
  await expect(outsideSrgb).toHaveAttribute('aria-pressed', 'false');
  const box = await outsideSrgb.boundingBox();
  expect(box && box.width >= 24 && box.height >= 24).toBe(true);

  // It follows the Colours chosen.
  await dialog.getByRole('combobox', { name: 'Colours' }).selectOption('display-p3');
  await expect(dialog.getByRole('button', { name: 'Show colours outside Display P3' })).toBeVisible();
  // A 16-bit PNG at its original size in Rec. 2020: nothing is outside it, so the toggle is off and says why.
  await dialog.getByRole('radio', { name: /^PNG/ }).check();
  await expect(dialog.getByRole('radio', { name: /^16-bit/ })).toBeChecked();
  await dialog.getByRole('combobox', { name: 'Colours' }).selectOption('rec2020');
  const rec2020 = dialog.getByRole('button', { name: 'Show colours outside Rec. 2020' });
  await expect(rec2020).toHaveAttribute('aria-disabled', 'true');
  await expect(rec2020).toHaveAccessibleDescription('Rec. 2020 holds every colour the editor works in.');
  await expect(rec2020).toHaveAttribute('title', 'Rec. 2020 holds every colour the editor works in.');
  // It stays focusable, so the reason reaches the keyboard; a press does nothing (a click would wait for it to be enabled).
  await rec2020.focus();
  await page.keyboard.press('Enter');
  await expect(rec2020).not.toHaveAttribute('aria-pressed', 'true');

  // Back to an sRGB JPEG: pressed, the drawing that comes has the warning, and a screen reader is told once it has.
  await dialog.getByRole('radio', { name: /^JPEG/ }).check();
  await dialog.getByRole('combobox', { name: 'Colours' }).selectOption('srgb');
  test.skip((await outsideSrgb.getAttribute('aria-disabled')) === 'true', 'This GPU renders in 8 bits: the warning is not available.');
  const image = await settled(page);
  const before = await image.getAttribute('src');
  await outsideSrgb.click();
  await expect(outsideSrgb).toHaveAttribute('aria-pressed', 'true');
  await nextDrawing(page, before);
  await expect(image).toHaveAttribute('data-gamut-warning', 'true');
  await expect(dialog.getByRole('status').filter({ hasText: 'Colours outside sRGB are shown in grey.' })).toHaveCount(1);

  // Preview only: not in the choices kept, not pressed when the dialog opens again.
  await chooseExportDestination(page, 'download');
  const coming = page.waitForEvent('download', { timeout: 120_000 });
  await startExport(page);
  await (await coming).delete();
  await expect(dialog.getByRole('button', { name: 'Done' })).toBeVisible({ timeout: 120_000 });
  expect(Object.keys((await remembered(page)) ?? {}).filter((key) => /gamut|view/i.test(key))).toEqual([]);
  await dialog.getByRole('button', { name: 'Done' }).click();
  await openExport(page);
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Show colours outside sRGB' })).toHaveAttribute('aria-pressed', 'false');
  await expect(await settled(page)).toHaveAttribute('data-gamut-warning', 'false');
});

for (const phone of [
  { width: 390, height: 844 },
  { width: 844, height: 390 },
]) {
  test.describe(`on a phone, ${phone.width} × ${phone.height}`, () => {
    test.use({ viewport: phone });

    test('the preview comes first, all six tabs are in reach, and nothing is cut off', async ({ page }) => {
      test.setTimeout(180_000);
      await page.goto('/');
      await page.getByRole('button', { name: /This browser/ }).click();
      await expect(page.getByText('Your library is empty')).toBeVisible();
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
      const chooser = page.waitForEvent('filechooser');
      await page.getByRole('menuitem', { name: /Choose photos/ }).click();
      await (await chooser).setFiles([{ name: 'alpha.jpg', mimeType: 'image/jpeg', buffer: await generatedJpeg(page, 40, 480, 320) }]);
      await page.getByRole('button', { name: /^Import 1 photo/ }).click();
      await expect(page.getByRole('gridcell')).toHaveCount(1, { timeout: 60_000 });
      await page.getByRole('gridcell').first().click();
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
      await page.getByRole('menuitem', { name: /^Export/ }).click();
      const dialog = page.getByRole('dialog', { name: 'Export 1 photo' });
      await expect(dialog).toBeVisible();
      const image = await settled(page);

      const outside = async (): Promise<string[]> =>
        dialog.evaluate((root) => {
          const out: string[] = [];
          for (const el of Array.from(root.querySelectorAll('button, input, select, textarea, [role="tab"]'))) {
            const r = el.getBoundingClientRect();
            if (r.width <= 1 || r.height <= 1) continue;
            if (r.right > window.innerWidth + 1 || r.left < -1) out.push(el.getAttribute('aria-label') ?? el.textContent?.trim() ?? el.tagName);
          }
          return out;
        });

      // Every tab is inside the window (they wrap rather than hide), and each one opens.
      const tabs = dialog.getByRole('tablist', { name: 'Export choices' }).getByRole('tab');
      await expect(tabs).toHaveText(['File', 'Size', 'Border', 'Watermark', 'Details', 'Save to']);
      for (const name of ['File', 'Size', 'Border', 'Watermark', 'Details', 'Save to']) {
        const tab = dialog.getByRole('tab', { name });
        await tab.scrollIntoViewIfNeeded();
        await tab.click();
        await expect(tab).toHaveAttribute('aria-selected', 'true');
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      expect(await outside()).toEqual([]);

      // The preview comes first: above the tabs on a phone held upright, beside them on its side.
      await image.scrollIntoViewIfNeeded();
      const picture = await image.boundingBox();
      const tabList = await dialog.getByRole('tablist', { name: 'Export choices' }).boundingBox();
      expect(picture && tabList && (picture.y + picture.height <= tabList.y || picture.x + picture.width <= tabList.x)).toBe(true);
      // The bar's two toggles are there, at least 24 px.
      for (const name of ['Show at 100 %', 'Show colours outside sRGB']) {
        const toggle = await dialog.getByRole('button', { name }).boundingBox();
        expect(toggle && toggle.width >= 24 && toggle.height >= 24).toBe(true);
      }

      // The watermark's controls, ticked, and the sharpening's, all inside the window.
      await exportTab(page, 'Watermark');
      await dialog.getByRole('checkbox', { name: 'Add a watermark' }).check();
      await dialog.getByRole('textbox', { name: 'Watermark text' }).fill('© Photonamous');
      expect(await outside()).toEqual([]);
      await exportTab(page, 'Size');
      await dialog.getByRole('radio', { name: 'Screen' }).check();
      await expect(dialog.getByRole('radio', { name: 'Standard' })).toBeChecked();
      expect(await outside()).toEqual([]);
      await dialog.getByRole('button', { name: 'Show at 100 %' }).click();
      await expect(image).toHaveAttribute('data-view', 'actual', { timeout: 60_000 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    });
  });
}
