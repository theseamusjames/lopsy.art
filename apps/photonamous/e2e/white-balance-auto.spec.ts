/**
 * Auto white balance on a photo that is not RAW: the engine measures the
 * photo before edits (`readSceneNeutral`) and the Mode menu's Auto sets
 * the relative Temperature and Tint from it. The photo is drawn in the
 * page: greys of several levels and a few colours, all under a warm,
 * slightly green light, saved as a PNG so nothing but the cast is in it.
 */
import { expect, test, type Page } from './test';
import { harnessSteps, imageStats, openHarness, previewCount, waitForPreview, waitForReady } from './harness';
import { showGroup } from './edit-panel';

/** The light's gains on linear sRGB: warm (red up, blue down) and a little green. */
const CAST: readonly [number, number, number] = [1.0, 0.86, 0.6];

async function openCastPhoto(page: Page): Promise<void> {
  await page.evaluate(async (cast) => {
    const encode = (v: number) => {
      const c = Math.min(1, Math.max(0, v));
      return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
    };
    const decode = (e: number) => (e <= 0.04045 ? e / 12.92 : ((e + 0.055) / 1.055) ** 2.4);
    // An sRGB colour as the warm light shows it.
    const under = (rgb: readonly [number, number, number]) => {
      const [r, g, b] = rgb.map((v, k) => encode(decode(v / 255) * (cast[k] ?? 1)));
      return `rgb(${r}, ${g}, ${b})`;
    };
    const width = 480;
    const height = 360;
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    // A border of colours and greys round a grey card in the middle.
    const border: (readonly [number, number, number])[] = [
      [200, 160, 140], [70, 120, 50], [120, 160, 220], [90, 90, 90], [190, 190, 190],
      [150, 60, 50], [60, 80, 140], [140, 140, 140], [230, 210, 120], [50, 50, 50],
    ];
    const cell = width / 10;
    for (let row = 0; row < height / cell; row++) {
      for (let col = 0; col < 10; col++) {
        ctx.fillStyle = under(border[(row * 3 + col) % border.length] ?? [128, 128, 128]);
        ctx.fillRect(col * cell, row * cell, cell, cell);
      }
    }
    ctx.fillStyle = under([128, 128, 128]);
    ctx.fillRect(width / 4, height / 4, width / 2, height / 2);
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    const transfer = new DataTransfer();
    transfer.items.add(new File([blob], 'warm-light.png', { type: 'image/png' }));
    const input = document.querySelector<HTMLInputElement>('[data-testid="harness-file"]');
    if (!input) throw new Error('no file input');
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, CAST);
}

/** How far the grey card is from grey in the latest preview: the largest channel difference, 0..255. */
async function cardCast(page: Page, index: number): Promise<{ red: number; green: number; blue: number; spread: number }> {
  const card = await imageStats(page, { kind: 'preview', index, which: 'screen', half: 'centre' });
  const { red, green, blue } = card;
  return { red, green, blue, spread: Math.max(red, green, blue) - Math.min(red, green, blue) };
}

const signed = (text: string) => Number(text.replace('−', '-').replace('+', ''));

test.describe('Auto white balance on a photo that is not RAW', () => {
  test('Auto takes most of the cast out, as one step, and gives the same answer again', async ({ page }) => {
    test.setTimeout(180_000);
    await openHarness(page, { fullSize: 'held' });
    await openCastPhoto(page);
    await waitForReady(page);
    await showGroup(page, 'Color');
    await waitForPreview(page, 0);
    const before = await cardCast(page, 0);
    // The card is warm: red over blue by a good deal.
    expect(before.red - before.blue).toBeGreaterThan(20);

    const mode = page.getByLabel('White balance mode');
    await expect(mode).toHaveValue('asShot');
    // Offered once the engine has measured the photo.
    await expect(mode.locator('option[value="auto"]')).toBeAttached({ timeout: 30_000 });
    const count = await previewCount(page);
    await mode.selectOption('auto');
    await expect(mode).toHaveValue('auto');
    expect(await harnessSteps(page)).toEqual(['White balance: Auto']);

    // The sliders show it: cooler, and a little magenta.
    const temperature = page.getByLabel('Temperature value');
    const tint = page.getByLabel('Tint value');
    const t = signed(await temperature.inputValue());
    const m = signed(await tint.inputValue());
    expect(t).toBeLessThan(-30);
    expect(m).toBeGreaterThan(0);

    await waitForPreview(page, count);
    const after = await cardCast(page, (await previewCount(page)) - 1);
    expect(after.spread, `the card was ${JSON.stringify(before)}, is ${JSON.stringify(after)}`).toBeLessThan(before.spread * 0.3);

    // Measured on the photo before edits: As shot and Auto again land on the same values.
    await mode.selectOption('asShot');
    await expect(temperature).toHaveValue('0');
    await mode.selectOption('auto');
    await expect(mode).toHaveValue('auto');
    expect(signed(await temperature.inputValue())).toBe(t);
    expect(signed(await tint.inputValue())).toBe(m);
    expect(await harnessSteps(page)).toEqual(['White balance: Auto', 'White balance: As shot', 'White balance: Auto']);
  });

  test('a slider moved from Auto makes it Custom', async ({ page }) => {
    await openHarness(page, { fullSize: 'held' });
    await openCastPhoto(page);
    await waitForReady(page);
    await showGroup(page, 'Color');
    const mode = page.getByLabel('White balance mode');
    await expect(mode.locator('option[value="auto"]')).toBeAttached({ timeout: 30_000 });
    await mode.selectOption('auto');
    const temperature = page.getByLabel('Temperature value');
    await temperature.fill(String(signed(await temperature.inputValue()) + 10));
    await temperature.press('Enter');
    await expect(mode).toHaveValue('custom');
  });
});
