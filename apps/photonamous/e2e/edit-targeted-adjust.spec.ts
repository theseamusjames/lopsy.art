import { expect, test, type Page } from './test';
import { showGroup } from './edit-panel';
import { harnessSteps as steps, waitForPreview, waitForReady } from './harness';
import { NONE, clientAt, coloursAt, luma, openPictures, photoBox, type PhotoBox, type PhotoPoint, type Rgb } from './mask-probe';

/**
 * Adjusting by dragging on the photo: Color by hue's and Curves' on-photo
 * tools, on a picture drawn in the page so every region is one exact
 * colour: a grey band over the top 40 %, a dark band under it, then an
 * orange patch on the left and a blue one on the right.
 */
const GREY = '#a0a0a0';
const DARK = '#484848';
const ORANGE = '#d06020';
const BLUE = '#2f5fd0';

const AT_GREY = { x: 0.5, y: 0.2 };
const AT_DARK = { x: 0.5, y: 0.5 };
const AT_ORANGE = { x: 0.25, y: 0.8 };
const AT_BLUE = { x: 0.75, y: 0.8 };
const REGIONS = [AT_GREY, AT_DARK, AT_ORANGE, AT_BLUE];

/** How far from grey a colour is: its widest channel spread. */
const spread = (c: Rgb): number => Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);

async function openPicture(page: Page): Promise<{ box: PhotoBox; plain: Rgb[] }> {
  await openPictures(page, [
    { color: GREY, x: 0, y: 0, width: 1, height: 0.4 },
    { color: DARK, x: 0, y: 0.4, width: 1, height: 0.2 },
    { color: ORANGE, x: 0, y: 0.6, width: 0.5, height: 0.4 },
    { color: BLUE, x: 0.5, y: 0.6, width: 0.5, height: 0.4 },
  ]);
  await waitForReady(page);
  await waitForPreview(page, 0);
  const box = await photoBox(page);
  return { box, plain: await coloursAt(page, box, REGIONS) };
}

/** Presses at `at` and drags `dyUp` CSS pixels up (negative: down), leaving the button down. */
async function pressAndDrag(page: Page, box: PhotoBox, at: PhotoPoint, dyUp: number): Promise<void> {
  const p = await clientAt(page, box, at);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x, p.y - dyUp, { steps: 8 });
}

const hueGroup = (page: Page) => page.getByRole('region', { name: 'Color by hue' });
const tool = (page: Page) => page.getByTestId('targeted-adjust');
const hint = (page: Page) => page.getByTestId('targeted-adjust-hint');

async function bandValue(page: Page, band: string, field: 'hue' | 'saturation' | 'luminance'): Promise<number> {
  return page.evaluate(
    ({ band, field }) => {
      const recipe = window.__photosHarness?.recipe as { colorByHue?: Record<string, Record<string, number>> } | null | undefined;
      return recipe?.colorByHue?.[band]?.[field] ?? 0;
    },
    { band, field },
  );
}

test.describe('Adjusting on the photo', () => {
  test('a drag up on the orange patch raises orange saturation, as one step, and the slider and the patch follow', async ({ page }) => {
    const { box, plain } = await openPicture(page);
    await showGroup(page, 'Color');
    const button = page.getByRole('button', { name: 'Adjust Color by hue on the photo' });
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(tool(page)).toBeVisible();
    await expect(hint(page)).toHaveText('Drag up or down on a colour to change its hue; the sliders do it by keyboard · Esc to finish');

    // The bar's choice and the section's tabs are one: Saturation in the bar opens the Saturation tab.
    await page.getByRole('radiogroup', { name: 'Color by hue adjusts' }).getByRole('radio', { name: 'Saturation' }).click();
    await expect(hueGroup(page).getByRole('tab', { name: 'Saturation' })).toHaveAttribute('aria-selected', 'true');
    await expect(hint(page)).toContainText('change its saturation');

    await pressAndDrag(page, box, AT_ORANGE, 60);
    // While it is dragged the bar says what changes; nothing is a step yet.
    await expect(hint(page)).toHaveText(/^Color by hue: orange saturation \+\d+$/);
    expect(await steps(page)).toEqual([]);
    await page.mouse.up();

    await expect.poll(() => steps(page)).toEqual([expect.stringMatching(/^Color by hue: orange saturation \+\d+$/)]);
    const orange = await bandValue(page, 'orange', 'saturation');
    expect(orange).toBeGreaterThanOrEqual(25);
    expect(orange).toBeLessThanOrEqual(30);
    expect((await steps(page))[0]).toBe(`Color by hue: orange saturation +${orange}`);
    // The orange band's slider moved with it.
    await expect(hueGroup(page).getByRole('slider', { name: 'Orange', exact: true })).toHaveValue(String(orange));
    // Its neighbour took its share, less; the other bands are as they were.
    expect(await bandValue(page, 'blue', 'saturation')).toBe(0);
    expect(await bandValue(page, 'green', 'saturation')).toBe(0);

    // The orange patch is more colourful; the blue patch and the grey are as they were.
    await expect.poll(async () => spread((await coloursAt(page, box, [AT_ORANGE]))[0] ?? NONE), { timeout: 15_000 }).toBeGreaterThan(spread(plain[2] ?? NONE) + 8);
    const after = await coloursAt(page, box, REGIONS);
    for (const i of [0, 3]) expect(Math.abs(luma(after[i] ?? NONE) - luma(plain[i] ?? NONE))).toBeLessThan(3);
    expect(Math.abs(spread(after[3] ?? NONE) - spread(plain[3] ?? NONE))).toBeLessThan(3);

    // The tool stays on for another drag; Escape ends it, and only it.
    await expect(tool(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(tool(page)).toHaveCount(0);
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('edit-view')).toBeVisible();
  });

  test('Escape during a drag puts the photo back and makes no step; a press on grey says why nothing changes', async ({ page }) => {
    const { box, plain } = await openPicture(page);
    await showGroup(page, 'Color');
    await page.getByRole('button', { name: 'Adjust Color by hue on the photo' }).click();
    await page.getByRole('radio', { name: 'Luminance' }).click();

    await pressAndDrag(page, box, AT_BLUE, -80);
    await expect(hint(page)).toHaveText(/^Color by hue: blue luminance −\d+$/);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(await steps(page)).toEqual([]);
    expect(await bandValue(page, 'blue', 'luminance')).toBe(0);
    await expect.poll(async () => luma((await coloursAt(page, box, [AT_BLUE]))[0] ?? NONE)).toBeCloseTo(luma(plain[3] ?? NONE), 0);
    // Escape put back the drag, not the tool.
    await expect(tool(page)).toBeVisible();

    await pressAndDrag(page, box, AT_GREY, 40);
    await page.mouse.up();
    await expect(hint(page)).toHaveText('That spot is almost grey: Color by hue changes colours. Press on a colour.');
    expect(await steps(page)).toEqual([]);
  });

  test('a drag up on the dark band adds a point at its tone to the luminance curve and lightens it', async ({ page }) => {
    const { box, plain } = await openPicture(page);
    // Curves shows another channel; its tool shows Luminance, the curve it moves.
    const curves = page.getByRole('region', { name: 'Curves' });
    const button = page.getByRole('button', { name: 'Adjust Curves on the photo' });
    await button.click();
    await curves.getByRole('tab', { name: 'Red' }).click();
    await button.click();
    await button.click();
    await expect(curves.getByRole('tab', { name: 'Luminance' })).toHaveAttribute('aria-selected', 'true');
    await expect(hint(page)).toHaveText('Drag up or down on a tone to lighten or darken it; the curve’s points do it by keyboard · Esc to finish');

    await pressAndDrag(page, box, AT_DARK, 50);
    await expect(hint(page)).toHaveText(/^Curves: point at \d+$/);
    await page.mouse.up();
    await expect.poll(() => steps(page)).toHaveLength(1);
    // #484848 is level 72.
    const [step] = await steps(page);
    const level = Number(/^Curves: point at (\d+)$/.exec(step ?? '')?.[1]);
    expect(Math.abs(level - 72)).toBeLessThanOrEqual(3);
    const curve = await page.evaluate(() => (window.__photosHarness?.recipe as { curves?: { luminance?: { x: number; y: number }[] } } | null | undefined)?.curves?.luminance ?? []);
    expect(curve).toHaveLength(3);
    expect((curve[1]?.y ?? 0) - (curve[1]?.x ?? 0)).toBeGreaterThan(0.05);
    await expect(curves.getByRole('slider', { name: 'Point 1' })).toHaveAttribute('aria-valuetext', new RegExp(`^input ${level}, output \\d+$`));

    await expect.poll(async () => luma((await coloursAt(page, box, [AT_DARK]))[0] ?? NONE), { timeout: 15_000 }).toBeGreaterThan(luma(plain[1] ?? NONE) + 10);
  });

  test('the tool hands the photo to the white-balance picker and Crop, and takes it back', async ({ page }) => {
    await openPicture(page);
    await showGroup(page, 'Color');
    const button = page.getByRole('button', { name: 'Adjust Color by hue on the photo' });
    await button.click();
    await expect(tool(page)).toBeVisible();

    await page.getByRole('button', { name: 'Pick a neutral grey' }).click();
    await expect(page.getByTestId('white-balance-picker')).toBeVisible();
    await expect(tool(page)).toHaveCount(0);
    await expect(button).toHaveAttribute('aria-pressed', 'false');

    await button.click();
    await expect(tool(page)).toBeVisible();
    await expect(page.getByTestId('white-balance-picker')).toHaveCount(0);

    await page.getByRole('button', { name: 'Crop', exact: true }).click();
    await expect(page.getByTestId('crop-tool')).toBeVisible();
    await expect(tool(page)).toHaveCount(0);
    // While Crop is open the photo is Crop's.
    await expect(button).toBeDisabled();
  });
});
