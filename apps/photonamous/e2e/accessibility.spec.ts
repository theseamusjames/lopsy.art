import { writeFileSync } from 'node:fs';
import { expect, test, type Page } from './test';
import { axeViolations } from './axe';
import { filterRow, generatedJpeg, importFiles, importStrip, openFilterPanel, tickFilter, tiles, toast } from './library';
import { withExif } from './exif';
import { newMask } from './masks';
import { exportTab } from './export-dialog';
import { railButton, showGroup, type PanelGroupName } from './edit-panel';
import { SYNTHETIC_PRINT_PROFILE } from './print-profiles';
import { fixtureJpegs, openPlayground, servePlayground } from './playground';

/**
 * Accessibility (WCAG 2.2 AA): axe-core's rules run on every view of the
 * app as a user reaches it, in the library on "This browser". A11Y_REPORT
 * names a JSON file to write every violation to. What only a build with
 * Google sign-in shows is in accessibility.drive.spec.ts.
 */

interface Violation {
  readonly state: string;
  readonly id: string;
  readonly impact: string | null;
  readonly help: string;
  readonly nodes: { readonly target: string; readonly html: string; readonly summary: string }[];
}

const found: Violation[] = [];

test.use({ actionTimeout: 15_000 });

async function scan(page: Page, state: string): Promise<void> {
  for (const v of await axeViolations(page)) found.push({ state, ...v });
}

async function step(page: Page, state: string, action: () => Promise<void>): Promise<void> {
  try {
    await action();
    await scan(page, state);
  } catch (error) {
    found.push({ state, id: 'step-failed', impact: null, help: String(error).slice(0, 300), nodes: [] });
  }
}

test.afterAll(() => {
  const report = process.env.A11Y_REPORT;
  if (report) writeFileSync(report, JSON.stringify(found, null, 2));
});

test('every view, as a user reaches it', async ({ page }) => {
  test.setTimeout(600_000);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Photonamous' })).toBeVisible({ timeout: 15_000 });
  await scan(page, 'start screen');

  await step(page, 'empty library', async () => {
    await page.getByRole('button', { name: /This browser/ }).click();
    await expect(page.getByText('Your library is empty')).toBeVisible({ timeout: 15_000 });
  });

  await step(page, 'import menu', async () => {
    await page.getByRole('button', { name: /Import photos/ }).first().click();
    await expect(page.getByRole('menuitem', { name: /Choose photos/ })).toBeVisible({ timeout: 15_000 });
  });

  const files = [];
  for (const [i, hue] of [20, 140, 260].entries()) files.push({ name: `photo-${i + 1}.jpg`, mimeType: 'image/jpeg', buffer: await generatedJpeg(page, hue, 640, 480) });
  await step(page, 'import sheet', async () => {
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('menuitem', { name: /Choose photos/ }).click();
    await (await chooser).setFiles(files);
    await expect(page.getByRole('button', { name: /^Import 3 photo/ })).toBeVisible({ timeout: 15_000 });
  });

  await step(page, 'import done, said in a toast', async () => {
    await page.getByRole('button', { name: /^Import 3 photo/ }).click();
    await expect(toast(page, /^Imported \d+ photo/)).toBeVisible({ timeout: 60_000 });
  });

  await step(page, 'library grid', async () => {
    await page.getByRole('button', { name: /^All photos/ }).click();
    await expect(tiles(page)).toHaveCount(3);
    await expect(tiles(page).first().locator('img')).toBeVisible({ timeout: 30_000 });
    // The status bar is scanned with the view it sits under: the count and the display. The renderer is
    // named once an engine has started, which an import of photos with their previews need not do.
    await expect(page.getByTestId('status-display')).toBeVisible({ timeout: 30_000 });
  });

  await step(page, 'photo selected', async () => {
    await tiles(page).first().click();
    await page.keyboard.press('3');
    await expect(page.getByTestId('status-selected')).toBeVisible();
  });

  await step(page, 'filter panel, one filter on', async () => {
    const panel = await openFilterPanel(page);
    await tickFilter(panel, 'File type', /^JPEG/);
    await expect(panel.getByRole('button', { name: 'Clear all filters' })).not.toHaveAttribute('aria-disabled', 'true');
  });
  await page.getByRole('dialog', { name: 'Filter', exact: true }).getByRole('button', { name: 'Clear all filters' }).click();
  await page.keyboard.press('Escape');

  await step(page, 'More menu', async () => {
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(page.getByRole('menu', { name: 'More' })).toBeVisible({ timeout: 15_000 });
  });
  await page.keyboard.press('Escape');

  await step(page, 'photo actions menu', async () => {
    await tiles(page).first().click({ button: 'right' });
    await expect(page.getByRole('menu', { name: 'Photo actions' })).toBeVisible({ timeout: 15_000 });
  });
  await page.keyboard.press('Escape');

  await step(page, 'sync panel', async () => {
    await page.getByRole('button', { name: /Saved/ }).click();
  });
  await page.keyboard.press('Escape');

  await step(page, 'keyboard shortcuts', async () => {
    await page.getByRole('button', { name: 'Keyboard shortcuts' }).click();
  });
  await page.keyboard.press('Escape');

  await step(page, 'settings', async () => {
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible({ timeout: 15_000 });
  });
  for (const section of ['Data', 'Cloud provider']) {
    await step(page, `settings, ${section}`, async () => {
      await page.getByRole('dialog', { name: 'Settings' }).getByRole('tab', { name: section }).click();
    });
  }
  await page.keyboard.press('Escape');

  await step(page, 'export dialog', async () => {
    await tiles(page).first().click();
    await page.getByRole('banner').getByRole('button', { name: /^Export/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 15_000 });
  });
  // The HDR formats: each with its help line, no colour choice, sizes that never enlarge; the gain-map JPEG with Quality.
  await step(page, 'export dialog, HDR JPEG', async () => {
    await page.getByRole('radio', { name: 'HDR JPEG (gain map)' }).check();
    await expect(page.getByRole('slider', { name: 'Quality' })).toBeVisible({ timeout: 15_000 });
  });
  await step(page, 'export dialog, HDR PNG', async () => {
    await page.getByRole('radio', { name: 'HDR PNG (16-bit, PQ)' }).check();
    await exportTab(page, 'Size');
    await page.getByRole('combobox', { name: 'Size' }).selectOption('long');
    await expect(page.getByText('HDR files are never enlarged: a photo smaller than this stays as it is.')).toBeVisible({ timeout: 15_000 });
  });
  // A print space, with the line under Colours that says what it is for.
  await step(page, 'export dialog, Adobe RGB (1998) compatible', async () => {
    await exportTab(page, 'File');
    await page.getByRole('radio', { name: /^JPEG/ }).check();
    await page.getByRole('combobox', { name: 'Colours' }).selectOption('adobe-rgb');
    await expect(page.getByText(/^Tagged with an Adobe RGB \(1998\) compatible profile/)).toBeVisible({ timeout: 15_000 });
  });
  // The other tabs. Size, with a fixed size: the shapes, the numbers with their units, the colour as picker, text and buttons.
  await step(page, 'export dialog, a fixed size', async () => {
    await exportTab(page, 'File');
    await page.getByRole('radio', { name: /^PNG/ }).check();
    await page.getByRole('combobox', { name: 'Colours' }).selectOption('srgb');
    await exportTab(page, 'Size');
    await page.getByRole('combobox', { name: 'Size' }).selectOption('fixed');
    await expect(page.getByText('At this size the PNG is written in 8 bits', { exact: false })).toBeVisible({ timeout: 15_000 });
  });
  await step(page, 'export dialog, a number out of range', async () => {
    await page.getByRole('spinbutton', { name: 'Height (px)' }).fill('3');
    await expect(page.getByRole('spinbutton', { name: 'Height (px)' })).toHaveAttribute('aria-invalid', 'true');
  });
  await step(page, 'export dialog, a border and a film edge', async () => {
    await page.getByRole('spinbutton', { name: 'Height (px)' }).fill('1350');
    await exportTab(page, 'Border');
    await page.getByRole('checkbox', { name: 'Add a border' }).check();
    await page.getByRole('spinbutton', { name: 'Outer corner radius' }).fill('3');
    await page.getByRole('checkbox', { name: /^Film edge/ }).check();
  });
  await step(page, 'export dialog, details', async () => {
    await exportTab(page, 'Details');
    await expect(page.getByRole('checkbox', { name: 'Remove location' })).toBeVisible({ timeout: 15_000 });
  });
  await step(page, 'export dialog, save to', async () => {
    await exportTab(page, 'Save to');
    await expect(page.getByRole('textbox', { name: 'File names' })).toBeVisible({ timeout: 15_000 });
  });
  // Sharpening, in Size: what it is for, and how much.
  await step(page, 'export dialog, sharpening', async () => {
    await exportTab(page, 'Size');
    await page.getByRole('radiogroup', { name: 'Sharpen for' }).getByRole('radio', { name: 'Matte paper' }).check();
    await expect(page.getByRole('radiogroup', { name: 'Amount' }).getByRole('radio', { name: 'Standard' })).toBeChecked({ timeout: 15_000 });
  });
  // The watermark, ticked and typed: its text, typeface, sliders, colour and the nine places.
  await step(page, 'export dialog, a watermark', async () => {
    await exportTab(page, 'Watermark');
    await page.getByRole('checkbox', { name: 'Add a watermark' }).check();
    await expect(page.getByText('Type the text to add.')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('textbox', { name: 'Watermark text' }).fill('© Photonamous');
    await expect(page.getByRole('radiogroup', { name: 'Position' }).getByRole('radio', { name: 'Bottom right' })).toHaveAttribute('aria-checked', 'true');
  });
  // The preview's bar with both toggles pressed: at 100 %, and the gamut warning (where this GPU can show it).
  await step(page, 'export dialog, the preview at 100 % with the gamut warning', async () => {
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Show at 100 %' }).click();
    await dialog.getByRole('button', { name: /^Show colours outside/ }).focus();
    await page.keyboard.press('Enter');
    await expect(dialog.getByRole('button', { name: 'Show at 100 %' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('export-preview-image')).toHaveAttribute('data-view', 'actual', { timeout: 60_000 });
  });
  // Choices that cannot be exported (a border too wide for the fixed size): said in the tab that fixes them, which is marked, and by the button.
  await step(page, 'export dialog, choices that cannot be exported', async () => {
    await exportTab(page, 'Border');
    await page.getByRole('combobox', { name: 'Measured in' }).selectOption('px');
    await page.getByRole('spinbutton', { name: 'Border width (px)' }).fill('600');
    await exportTab(page, 'File');
    await expect(page.getByRole('tab', { name: /Border.*cannot be exported yet/ })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: /^Can’t export yet: see Border/ })).toBeVisible();
  });
  await step(page, 'export dialog, the reason it cannot be exported', async () => {
    await page.getByRole('button', { name: /^Can’t export yet: see Border/ }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'The border leaves no room' })).toBeFocused({ timeout: 15_000 });
  });
  // Where the export goes: the menu beside the button that starts it.
  await step(page, 'export dialog, where it goes', async () => {
    await page.getByRole('spinbutton', { name: 'Border width (px)' }).fill('20');
    await page.getByRole('dialog').getByRole('button', { name: 'Where the export goes' }).click();
    await expect(page.getByRole('menu', { name: 'Where the export goes' })).toBeVisible({ timeout: 15_000 });
  });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  await step(page, 'new version dialog', async () => {
    // The Export dialog's preview started an engine: from here the library's status bar names the renderer too.
    await expect(page.getByTestId('status-renderer')).toBeVisible({ timeout: 30_000 });
    await tiles(page).first().click({ button: 'right' });
    await page.getByRole('menu', { name: 'Photo actions' }).getByRole('menuitem', { name: 'New version' }).click();
    await expect(page.getByRole('dialog', { name: 'New version' })).toBeVisible({ timeout: 15_000 });
  });
  await page.keyboard.press('Escape');

  await step(page, 'copy edits dialog', async () => {
    await tiles(page).first().click();
    await page.keyboard.press('Control+Shift+C');
    await expect(page.getByRole('dialog', { name: /Copy edits/ })).toBeVisible({ timeout: 15_000 });
  });
  await page.keyboard.press('Escape');

  await step(page, 'compare view', async () => {
    await tiles(page).nth(0).click();
    await tiles(page).nth(1).click({ modifiers: ['Shift'] });
    await page.getByRole('button', { name: /^Two up/ }).click();
  });
  await page.keyboard.press('Escape');

  await step(page, 'single view', async () => {
    await tiles(page).first().dblclick();
  });
  await page.keyboard.press('Escape');

  await step(page, 'edit view', async () => {
    await tiles(page).first().click();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('edit-view')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('slider', { name: 'Exposure' })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('status-photo-size')).toBeVisible({ timeout: 60_000 });
  });

  const edit = page.getByTestId('edit-view');
  await step(page, 'edit view, white balance set to Auto on a JPEG', async () => {
    await showGroup(page, 'Color');
    const section = edit.getByRole('button', { name: 'White balance', exact: true });
    if ((await section.getAttribute('aria-expanded')) === 'false') await section.click();
    const mode = edit.getByLabel('White balance mode');
    await expect(mode.locator('option[value="auto"]')).toBeAttached({ timeout: 30_000 });
    await mode.selectOption('auto');
    await expect(mode).toHaveValue('auto');
  });
  // Back as it was for the states after this one.
  await edit.getByLabel('White balance mode').selectOption('asShot', { timeout: 5_000 }).catch(() => undefined);

  // Each group of the Edit panel, every tool of it open.
  for (const group of ['Light', 'Color', 'Detail', 'Lens', 'Framing', 'Finish'] satisfies PanelGroupName[]) {
    await step(page, `edit view, ${group} with every tool open`, async () => {
      await showGroup(page, group);
      for (const toggle of await edit.getByTestId('edit-panel').locator('button[aria-expanded="false"]').all()) {
        if (await toggle.isVisible()) await toggle.click();
      }
    });
  }

  await step(page, 'edit view, Starred with nothing starred', async () => {
    await railButton(page, 'Starred').click();
    await expect(edit.getByText('Nothing starred yet.', { exact: false })).toBeVisible();
  });

  await step(page, 'edit view, Starred with a copy of Tone', async () => {
    await showGroup(page, 'Light');
    await edit.getByRole('button', { name: 'Star Tone', exact: true }).click();
    await railButton(page, 'Starred').click();
    await expect(edit.getByTestId('edit-panel').getByRole('region', { name: 'Tone', exact: true })).toBeVisible();
  });
  await showGroup(page, 'Light');
  await edit.getByRole('button', { name: 'Star Tone', exact: true }).click();

  await step(page, 'edit view, the right column hidden, the picture by hue on the rail', async () => {
    await edit.getByRole('button', { name: 'Hide the right column', exact: true }).click();
    await expect(edit.getByRole('button', { name: 'Show the right column', exact: true })).toBeVisible();
    await expect(edit.getByTestId('hue-bar')).toBeVisible({ timeout: 30_000 });
  });
  await edit.getByRole('button', { name: 'Show the right column', exact: true }).click();

  await step(page, 'edit view, a section hidden by its eye', async () => {
    await showGroup(page, 'Light');
    await edit.getByRole('button', { name: 'Hide Tone', exact: true }).click();
    await expect(page.getByTestId('hidden-badge')).toHaveText('Without Tone');
  });
  await edit.getByRole('button', { name: 'Hide Tone', exact: true }).click();

  // History's menu, and the dialog each of its items asks with (the white balance above left steps to act on).
  await step(page, 'edit view, History options menu open', async () => {
    await edit.getByRole('button', { name: 'History options' }).click();
    await expect(page.getByRole('menu', { name: 'History options' })).toBeVisible();
  });
  await step(page, 'edit view, Revert to original asked', async () => {
    await page.getByRole('menu', { name: 'History options' }).getByRole('menuitem', { name: /^Revert to original/ }).click();
    await expect(page.getByRole('dialog', { name: 'Revert to original?' })).toBeVisible();
  });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Defringe's picker: its bar over the photo, the button pressed.
  await showGroup(page, 'Lens');
  const defringe = edit.getByRole('button', { name: 'Edge Fringing', exact: true });
  if ((await defringe.getAttribute('aria-expanded')) !== 'true') await defringe.click();
  await step(page, 'edit view, Edge Fringing picking a fringe', async () => {
    await edit.getByRole('button', { name: 'Pick a fringe', exact: true }).click();
    await expect(page.getByTestId('range-picker-hint')).toHaveText('Click a coloured fringe · Esc to cancel');
  });
  await edit.getByRole('button', { name: 'Pick a fringe', exact: true }).click();
  await expect(page.getByTestId('range-picker-hint')).toHaveCount(0);

  // The on-photo tools: Color by hue's with its choice of control in the bar over the photo, and Curves'.
  await step(page, 'edit view, Color by hue adjusted on the photo', async () => {
    await showGroup(page, 'Color');
    await edit.getByRole('button', { name: 'Adjust Color by hue on the photo', exact: true }).click();
    await expect(page.getByRole('radiogroup', { name: 'Color by hue adjusts' })).toBeVisible();
  });
  await step(page, 'edit view, Curves adjusted on the photo', async () => {
    await showGroup(page, 'Light');
    await edit.getByRole('button', { name: 'Adjust Curves on the photo', exact: true }).click();
    await expect(page.getByTestId('targeted-adjust-hint')).toContainText('tone');
  });
  await page.keyboard.press('Escape');
  await step(page, 'edit view, monochrome with the black & white mix open', async () => {
    await showGroup(page, 'Color');
    await edit.getByRole('combobox', { name: 'Profile' }).selectOption({ label: 'Monochrome' });
    const mix = edit.getByRole('region', { name: 'Black & white mix', exact: true });
    await expect(mix).toBeVisible({ timeout: 15_000 });
    const toggle = mix.getByRole('button', { name: 'Black & white mix', exact: true });
    if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
    await expect(mix.getByRole('slider', { name: 'Blue', exact: true })).toBeVisible();
  });
  await edit.getByRole('combobox', { name: 'Profile' }).selectOption({ index: 0 });
  // Color curves open on Saturation by hue, a point bent by keyboard and focused: its tab carries a dot, the readout shows.
  await step(page, 'edit view, color curves with one bent', async () => {
    const section = edit.getByRole('region', { name: 'Color curves', exact: true });
    const heading = section.getByRole('button', { name: 'Color curves', exact: true });
    if ((await heading.getAttribute('aria-expanded')) !== 'true') await heading.click();
    await section.getByRole('tab', { name: 'Saturation by hue' }).click();
    const point = section.getByRole('slider', { name: 'Point 3', exact: true });
    await point.focus();
    await page.keyboard.press('ArrowUp');
    await expect(section.getByRole('tab', { name: 'Saturation by hue (changed)' })).toBeVisible();
  });

  await step(page, 'edit view, crop tool', async () => {
    await page.keyboard.press('r');
  });
  // Custom's width and height boxes, one refused and the reason under the options.
  await step(page, 'edit view, crop tool, custom ratio refused', async () => {
    const bar = page.getByRole('group', { name: 'Crop options' });
    await bar.getByRole('combobox', { name: 'Aspect' }).selectOption('custom');
    await bar.getByRole('textbox', { name: 'Ratio width' }).fill('0');
    await expect(bar.getByText('Each side of the ratio needs a number above 0.')).toBeVisible();
  });
  await page.getByRole('group', { name: 'Crop options' }).getByRole('combobox', { name: 'Aspect' }).selectOption('original');
  // The options dragged by their grip to the stage's top right corner, where they stay.
  await step(page, 'edit view, crop tool, options moved', async () => {
    const stage = await page.getByTestId('crop-tool').boundingBox();
    const bar = page.getByRole('group', { name: 'Crop options' });
    const grip = bar.getByRole('button', { name: 'Move crop options' });
    const g = await grip.boundingBox();
    if (!stage || !g) throw new Error('no crop options');
    await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
    await page.mouse.down();
    await page.mouse.move(stage.x + stage.width + 100, Math.max(1, stage.y - 100), { steps: 10 });
    await page.mouse.up();
    await expect.poll(async () => Math.round(((await bar.boundingBox())?.y ?? 0) - stage.y)).toBe(8);
  });
  await page.keyboard.press('Escape');

  // Two upright lines and a level one drawn: the bar says the level one is left out, and Apply is enabled.
  await step(page, 'edit view, perspective guides with lines drawn', async () => {
    await showGroup(page, 'Framing');
    await edit.getByRole('button', { name: 'Guides Perspective', exact: true }).click();
    const surface = await page.getByTestId('perspective-guides').boundingBox();
    if (!surface) throw new Error('no perspective guides');
    const lines = [
      [0.35, 0.4, 0.37, 0.85],
      [0.65, 0.4, 0.63, 0.85],
      [0.3, 0.6, 0.7, 0.62],
    ] as const;
    for (const [x0, y0, x1, y1] of lines) {
      await page.mouse.move(surface.x + surface.width * x0, surface.y + surface.height * y0);
      await page.mouse.down();
      await page.mouse.move(surface.x + surface.width * x1, surface.y + surface.height * y1, { steps: 5 });
      await page.mouse.up();
    }
    await expect(page.getByTestId('guides-text')).toHaveText('2 upright, 1 level: draw another level line, or Apply without it.');
  });
  await page.keyboard.press('Escape');

  // Perspective's Auto: its menu open, then what it said once it looked for lines.
  await step(page, 'edit view, perspective Auto menu open', async () => {
    await edit.getByRole('button', { name: 'Auto Perspective', exact: true }).click();
    await expect(page.getByRole('menu', { name: 'Auto perspective' })).toBeVisible();
  });
  await step(page, 'edit view, perspective Auto said what it did', async () => {
    // What it says shows in the section, open.
    const heading = edit.getByRole('region', { name: 'Perspective', exact: true }).getByRole('button', { name: 'Perspective', exact: true });
    if ((await heading.getAttribute('aria-expanded')) !== 'true') {
      await page.keyboard.press('Escape');
      await heading.click();
      await edit.getByRole('button', { name: 'Auto Perspective', exact: true }).click();
    }
    await page.getByRole('menu', { name: 'Auto perspective' }).getByRole('menuitem', { name: /^Upright and level / }).click();
    await expect(edit.getByTestId('perspective-auto-note')).not.toBeEmpty({ timeout: 60_000 });
  });

  await step(page, 'edit view, masks', async () => {
    await edit.getByRole('button', { name: 'Mask', exact: true }).click();
    await newMask(page, 'Radial');
  });

  await step(page, 'edit view, masks, colour grading added to one', async () => {
    await edit.getByRole('button', { name: 'Add adjustment', exact: true }).click();
    await page.getByRole('menu', { name: 'Adjustments' }).getByRole('menuitem', { name: 'Color grading', exact: true }).click();
    await expect(edit.getByRole('group', { name: 'Mask 1 color grading', exact: true })).toBeVisible();
  });

  await step(page, 'edit view, masks, color curves added to one', async () => {
    await edit.getByRole('button', { name: 'Add adjustment', exact: true }).click();
    await page.getByRole('menu', { name: 'Adjustments' }).getByRole('menuitem', { name: 'Color curves', exact: true }).click();
    await expect(edit.getByRole('group', { name: 'Mask 1 color curves', exact: true })).toBeVisible();
  });

  await step(page, 'edit view, masks, one hidden by its eye', async () => {
    await edit.getByRole('button', { name: 'Hide Mask 1', exact: true }).click();
    await expect(edit.getByTestId('hidden-badge')).toHaveText('Without Mask 1');
  });
  await edit.getByRole('button', { name: 'Hide Mask 1', exact: true }).click();

  await step(page, 'edit view, masks, New mask menu open', async () => {
    await edit.getByRole('button', { name: 'New mask', exact: true }).click();
    await expect(page.getByRole('menu', { name: 'New mask' })).toBeVisible();
  });
  await page.keyboard.press('Escape');

  await step(page, 'edit view, masks, renaming one', async () => {
    await edit.getByRole('button', { name: 'Rename Mask 1', exact: true }).click();
    await expect(edit.getByLabel('Mask name')).toBeFocused();
  });
  await page.keyboard.press('Escape');

  await step(page, 'edit view, masks, Show mask on', async () => {
    await page.getByRole('group', { name: 'Photo' }).focus();
    await page.keyboard.press('o');
  });

  await step(page, 'edit view, masks, Position open', async () => {
    const position = edit.getByRole('button', { name: 'Position', exact: true });
    await position.click();
    await expect(position).toHaveAttribute('aria-expanded', 'true');
  });

  await step(page, 'edit view, masks, a brush mask open with its controls', async () => {
    await newMask(page, 'Brush');
    await expect(edit.getByRole('group', { name: 'Mask 2 brush', exact: true })).toBeVisible();
  });

  await step(page, 'edit view, masks, a brush that follows edges', async () => {
    const follow = edit.getByRole('group', { name: 'Mask 2 brush', exact: true }).getByRole('button', { name: 'Follow edges', exact: true });
    await follow.click();
    await expect(follow).toHaveAttribute('aria-pressed', 'true');
  });

  await step(page, 'edit view, masks, a brightness range open with its controls', async () => {
    await newMask(page, 'Brightness range');
    await expect(page.getByTestId('range-picker')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('range-picker')).toHaveCount(0);
    await expect(edit.getByRole('group', { name: 'Mask 3 brightness range', exact: true })).toBeVisible();
  });

  await step(page, 'edit view, masks, a color range with its picker on', async () => {
    await newMask(page, 'Color range');
    await expect(edit.getByRole('group', { name: 'Mask 4 color range', exact: true })).toBeVisible();
    await expect(page.getByTestId('range-picker-hint')).toBeVisible();
  });
  await page.keyboard.press('Escape');

  await step(page, 'edit view, masks, a combined mask open with its list of components', async () => {
    await edit.getByRole('button', { name: 'Add to mask', exact: true }).click();
    await page.getByRole('menu', { name: 'Add to mask' }).getByRole('menuitem', { name: /^Brush/ }).click();
    await expect(edit.getByRole('list', { name: 'Mask 4 components', exact: true }).getByRole('listitem')).toHaveCount(2);
  });

  await step(page, 'edit view, masks, how a component combines, its menu open', async () => {
    await edit.getByRole('button', { name: 'How Brush combines: Add', exact: true }).click();
    await expect(page.getByRole('menu', { name: 'How Brush combines' })).toBeVisible();
  });
  await page.keyboard.press('Escape');

  await step(page, 'edit view, spot fixes, the empty list', async () => {
    await railButton(page, 'Spot fixes').click();
    await expect(edit.getByTestId('spot-panel').getByText('Click the photo to add a spot.')).toBeVisible();
  });

  await step(page, 'edit view, spot fixes, a spot placed and its row unfolded', async () => {
    const canvas = await edit.getByTestId('edit-canvas').boundingBox();
    if (!canvas) throw new Error('no canvas');
    await page.mouse.click(canvas.x + canvas.width * 0.45, canvas.y + canvas.height * 0.5);
    const row = edit.getByTestId('spot-panel').getByRole('button', { name: /^Spot 1 ?, / });
    await expect(row).toBeVisible({ timeout: 30_000 });
    await row.click();
    await expect(edit.getByTestId('spot-panel').getByRole('group', { name: 'Spot 1', exact: true })).toBeVisible();
    await expect(edit.getByTestId('spot-handles').locator('[data-spot-id]')).toHaveCount(1);
  });

  await step(page, 'edit view, spot fixes hidden by their eye', async () => {
    await edit.getByRole('button', { name: 'Hide Spot fixes', exact: true }).click();
    await expect(edit.getByTestId('hidden-badge')).toHaveText('Without Spot fixes');
  });
  await edit.getByRole('button', { name: 'Hide Spot fixes', exact: true }).click();

  await step(page, 'edit view, preview a print, options open with no profile', async () => {
    await edit.getByTestId('print-preview-options').click();
    await expect(edit.getByTestId('print-preview-panel')).toContainText('No printer profiles yet');
  });
  await step(page, 'edit view, preview a print, a SYNTHETIC profile added and the warning on', async () => {
    await edit.getByTestId('print-profile-input').setInputFiles(SYNTHETIC_PRINT_PROFILE);
    await expect(edit.getByTestId('tool-print-preview')).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
    await edit.getByTestId('print-preview-warn').check();
  });
  await page.keyboard.press('Escape');
  await step(page, 'edit view, preview a print on, options closed', async () => {
    await expect(edit.getByTestId('print-preview-panel')).toBeHidden();
  });
  await edit.getByTestId('tool-print-preview').click();
  await expect(edit.getByTestId('tool-print-preview')).toHaveAttribute('aria-pressed', 'false');

  await step(page, 'edit view, split before and after', async () => {
    await edit.getByRole('button', { name: 'Split' }).click();
  });

  await step(page, 'library after edit', async () => {
    await edit.getByRole('button', { name: 'Back to the library' }).click();
    await expect(tiles(page).first()).toBeVisible({ timeout: 15_000 });
  });

  await step(page, 'delete dialog', async () => {
    await tiles(page).last().click();
    await page.keyboard.press('Delete');
  });
  await page.keyboard.press('Escape');

  await step(page, 'check library', async () => {
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('dialog', { name: 'Settings' }).getByRole('tab', { name: 'Data' }).click();
    await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Check library' }).click();
    await expect(page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Check library' })).toBeEnabled({ timeout: 30_000 });
  });
  await page.keyboard.press('Escape');

  // More than four versions: the ones not selected are in a dropdown, with the check and bin of the one it shows.
  // On the second photo: the steps above gave the first one a Radial mask in the Edit view.
  await step(page, 'single view, versions dropdown', async () => {
    await tiles(page).nth(1).dblclick();
    const versions = page.getByRole('group', { name: 'Versions' });
    for (let i = 0; i < 4; i++) {
      await versions.getByRole('button', { name: 'New version' }).click();
      await page.getByRole('dialog', { name: 'New version' }).getByRole('button', { name: 'Create' }).click();
      await expect(page.getByRole('dialog', { name: 'New version' })).toHaveCount(0);
    }
    await expect(versions.getByRole('combobox', { name: 'Other versions' })).toBeVisible({ timeout: 15_000 });
  });

  await step(page, 'cull view', async () => {
    await page.keyboard.press('f');
    await expect(page.getByRole('dialog', { name: /^Full screen: / })).toBeVisible({ timeout: 15_000 });
  });
  await page.keyboard.press('Escape');

  // An import that did not go cleanly keeps its strip, with what failed.
  await step(page, 'import strip with a failure', async () => {
    await page.getByRole('button', { name: /Import photos/ }).first().click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('menuitem', { name: /Choose photos/ }).click();
    await (await chooser).setFiles([{ name: 'not-a-photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not a photo') }]);
    await page.getByRole('button', { name: /^Import 1 photo/ }).click();
    await importStrip(page).getByRole('button', { name: /could not be imported/ }).click({ timeout: 60_000 });
    await expect(importStrip(page).getByText('not-a-photo.jpg')).toBeVisible({ timeout: 15_000 });
  });

  await step(page, 'grade screen', async () => {
    await page.goto('/?grade=missing');
    // Its code is loaded when the page asks for it: the screen is reached when it shows.
    await expect(page.getByRole('heading', { level: 1, name: 'Grade in Photonamous' })).toBeVisible();
  });

  expect(found).toEqual([]);
});

test('the gallery grouped: its menus, sections, tabs, and a phone’s drawer and chips', async ({ page }) => {
  test.setTimeout(300_000);
  const before = found.length;
  await page.goto('/');
  await page.getByRole('button', { name: /This browser/ }).click();
  await expect(page.getByText('Your library is empty')).toBeVisible({ timeout: 15_000 });
  // A photo a month for eight months: more tabs than a narrow window's strip holds.
  const files = [];
  for (let month = 1; month <= 8; month++) {
    const jpeg = await generatedJpeg(page, month * 40, 160, 120);
    files.push({ name: `month-${month}.jpg`, buffer: withExif(jpeg, { capturedAt: `2025-0${month}-10T10:00:00`, make: 'FUJIFILM', model: 'X-T5' }) });
  }
  await importFiles(page, files);
  await page.getByRole('button', { name: /^All photos/ }).click();
  await expect(tiles(page)).toHaveCount(8);
  const row = filterRow(page);

  await step(page, 'Order menu', async () => {
    await row.getByRole('button', { name: /^Order/ }).click();
    await expect(page.getByRole('menu', { name: 'Order by' })).toBeVisible({ timeout: 15_000 });
  });
  await page.keyboard.press('Escape');

  await step(page, 'Group menu', async () => {
    await row.getByRole('button', { name: /^Group/ }).click();
    await expect(page.getByRole('menu', { name: 'Group by' })).toBeVisible({ timeout: 15_000 });
  });

  await step(page, 'grid in sections', async () => {
    await page.getByRole('menu', { name: 'Group by' }).getByRole('menuitemradio', { name: 'Month', exact: true }).click();
    await expect(page.getByRole('grid').getByRole('heading', { level: 2 }).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('radiogroup', { name: 'Groups as' })).toBeVisible();
  });

  await step(page, 'groups as tabs, the More menu open', async () => {
    await page.getByRole('radiogroup', { name: 'Groups as' }).getByRole('radio', { name: 'Tabs' }).click();
    await page.setViewportSize({ width: 800, height: 800 });
    await page.getByRole('button', { name: /^\d+ more$/ }).click();
    await expect(page.getByRole('menu', { name: 'More groups' })).toBeVisible({ timeout: 15_000 });
  });
  await page.keyboard.press('Escape');

  await step(page, 'groups as tabs, a group on show', async () => {
    await page.getByRole('tablist', { name: 'Groups' }).getByRole('tab').nth(1).click();
    await expect(page.getByRole('button', { name: /^Select all 1 in / })).toBeVisible({ timeout: 15_000 });
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await step(page, 'phone: the jump chips over the sections', async () => {
    await expect(page.getByRole('navigation', { name: 'Jump to a group' }).getByRole('button')).toHaveCount(8, { timeout: 15_000 });
    await page.getByRole('navigation', { name: 'Jump to a group' }).getByRole('button').nth(2).click();
  });

  const drawer = page.getByRole('dialog', { name: 'Filter, group and order' });
  await step(page, 'phone drawer, Filter tab with a kind open', async () => {
    await page.getByRole('group', { name: 'Filter, group and order' }).getByRole('button', { name: /^Filter/ }).click();
    await drawer.getByRole('button', { name: /^Camera/ }).click();
    await expect(drawer.getByRole('checkbox', { name: /^X-T5/ })).toBeVisible({ timeout: 15_000 });
  });
  for (const tab of ['Group', 'Order']) {
    await step(page, `phone drawer, ${tab} tab`, async () => {
      await drawer.getByRole('tab', { name: new RegExp(`^${tab}`) }).click();
      await expect(drawer.getByRole('radiogroup', { name: `${tab} by` })).toBeVisible({ timeout: 15_000 });
    });
  }
  await page.keyboard.press('Escape');

  expect(found.slice(before)).toEqual([]);
});

test('the playground: its header, its panel, its dialogs, its grid and a phone’s menu', async ({ page }) => {
  test.setTimeout(180_000);
  const before = found.length;
  await servePlayground(page, ['first', 'second'], await fixtureJpegs(page));
  await openPlayground(page, 'first');
  await step(page, 'playground: its welcome, the first time', async () => {
    await expect(page.getByRole('dialog', { name: 'Welcome to the playground!' })).toBeVisible({ timeout: 15_000 });
  });
  await page.getByRole('button', { name: "Let's go!" }).click();
  await scan(page, 'playground: the Edit view under its header');

  await step(page, 'playground: its panel', async () => {
    await page.getByRole('button', { name: 'Kept in this browser' }).click();
    await expect(page.getByRole('button', { name: 'Start over' })).toBeVisible({ timeout: 15_000 });
  });
  await step(page, 'playground: Start over, to confirm', async () => {
    await page.getByRole('button', { name: 'Start over' }).click();
    await expect(page.getByRole('dialog', { name: 'Start over?' })).toBeVisible({ timeout: 15_000 });
  });
  await page.keyboard.press('Escape');
  await step(page, 'playground: Use your own photos', async () => {
    await page.getByRole('button', { name: 'Import photos' }).click();
    await expect(page.getByRole('dialog', { name: 'Use your own photos' })).toBeVisible({ timeout: 15_000 });
  });
  await page.keyboard.press('Escape');
  await step(page, 'playground: the grid', async () => {
    await page.getByRole('button', { name: 'Back to the library' }).click();
    await expect(tiles(page)).toHaveCount(2, { timeout: 15_000 });
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await step(page, 'playground: a phone’s menu', async () => {
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: /Start over/ })).toBeVisible({ timeout: 15_000 });
  });
  await page.keyboard.press('Escape');

  expect(found.slice(before)).toEqual([]);
});
