import { expect, test, type Page } from './test';
import { openTool } from './edit-panel';
import { harnessSteps, waitForReady } from './harness';
import { clickPhoto, openPictures, photoBox } from './mask-probe';
import type { ScreenHook } from './layer-resample';

/**
 * Defringe (the Edit panel's Defringe section; the engine's stage 2f,
 * `lopsy_core::defringe`): a bright sky over a dark ground, with a purple
 * rim under the sky's edge and a green one over it, as a lens's axial
 * aberration leaves them, and a flat purple patch in the dark. Purple
 * fringes take the purple out of the rim; the patch, a purple object and
 * not a rim, keeps its colour; Green fringes take the green rim's out; the
 * section's eye shows the photo without it.
 */

const W = 480;
const H = 360;
/** The sky's edge, and each rim's rows (6 pixels each side of it). */
const EDGE = 144;
const RIM = 6;

function edits(page: Page) {
  return page.getByRole('complementary', { name: 'Edits' });
}

/** Shows the tool's group on the rail and opens the tool (edit-panel.ts). */
async function openSection(page: Page, title: string): Promise<void> {
  await openTool(page, title);
}

async function setValue(page: Page, label: string, value: string): Promise<void> {
  const readout = edits(page).getByLabel(`${label} value`, { exact: true }).first();
  await readout.fill(value);
  await readout.press('Enter');
}

async function openFringes(page: Page): Promise<void> {
  await openPictures(
    page,
    [
      // Dark, but clear of the view's #111111 surround, so photoBox finds the photo's edges.
      { color: '#303030', x: 0, y: 0, width: 1, height: 1 },
      { color: '#ffffff', x: 0, y: 0, width: 1, height: EDGE / H },
      // The green rim on the bright side, the purple one on the dark side.
      { color: '#b8f0c0', x: 0, y: (EDGE - RIM) / H, width: 1, height: RIM / H },
      { color: '#7038b0', x: 0, y: EDGE / H, width: 1, height: RIM / H },
      // A purple object, well away from the edge.
      { color: '#7038b0', x: 0.3, y: 0.62, width: 0.4, height: 0.3 },
    ],
    { width: W, height: H },
  );
  await waitForReady(page);
}

interface Chroma {
  /** Mean OkLab chroma of the purple rim's rows, the green rim's, and the patch's middle. */
  readonly purple: number;
  readonly green: number;
  readonly patch: number;
  /** Largest difference of any channel in the patch's middle from `kept`'s, when one was kept. */
  readonly patchMoved: number;
}

/** The rendered image's chroma where the fringes and the patch are; `keep` keeps the patch's pixels to compare later. */
async function chroma(page: Page, keep: boolean): Promise<Chroma> {
  return page.evaluate(
    async ({ edge, rim, keep }) => {
      const hook = (window as unknown as { __photonamousScreenEngine?: ScreenHook }).__photonamousScreenEngine;
      const read = await hook?.readRendered();
      if (!read || read.kind !== 'linear-f32') throw new Error('no linear render to read');
      const { width: w, height: h, pixels } = read;
      const sy = h / 360;
      // Linear Rec. 2020 to linear sRGB, then OkLab (Ottosson).
      const lab = (i: number): [number, number, number] => {
        const r0 = pixels[i] ?? 0;
        const g0 = pixels[i + 1] ?? 0;
        const b0 = pixels[i + 2] ?? 0;
        const r = 1.6605 * r0 - 0.5876 * g0 - 0.0728 * b0;
        const g = -0.1246 * r0 + 1.1329 * g0 - 0.0083 * b0;
        const b = -0.0182 * r0 - 0.1006 * g0 + 1.1187 * b0;
        const l = Math.cbrt(0.4122214708 * r + 0.5363329363 * g + 0.0514459929 * b);
        const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
        const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
        return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
      };
      const meanChroma = (y0: number, y1: number, x0: number, x1: number): number => {
        let sum = 0;
        let n = 0;
        for (let y = Math.round(y0 * sy); y < Math.round(y1 * sy); y++) {
          for (let x = Math.round(x0 * w); x < Math.round(x1 * w); x++) {
            const [, a, b] = lab((y * w + x) * 4);
            sum += Math.hypot(a, b);
            n += 1;
          }
        }
        return n > 0 ? sum / n : 0;
      };
      const patch = { y0: Math.round(0.7 * h), y1: Math.round(0.84 * h), x0: Math.round(0.38 * w), x1: Math.round(0.62 * w) };
      const store = window as unknown as { __defringePatch?: Float32Array };
      let moved = 0;
      const kept = store.__defringePatch;
      const now: number[] = [];
      for (let y = patch.y0; y < patch.y1; y++) for (let x = patch.x0; x < patch.x1; x++) for (let c = 0; c < 3; c++) now.push(pixels[(y * w + x) * 4 + c] ?? 0);
      if (kept) moved = now.reduce((m, v, i) => Math.max(m, Math.abs(v - (kept[i] ?? 0))), 0);
      if (keep) store.__defringePatch = Float32Array.from(now);
      return {
        purple: meanChroma(edge, edge + rim, 0.1, 0.9),
        green: meanChroma(edge - rim, edge, 0.1, 0.9),
        patch: meanChroma(patch.y0 / sy, patch.y1 / sy, 0.38, 0.62),
        patchMoved: moved,
      };
    },
    { edge: EDGE, rim: RIM, keep },
  );
}

test.describe('Edge Fringing', () => {
  test('takes purple and green rims out at a bright edge and leaves a purple object, as steps; its eye shows the photo without it', async ({ page }) => {
    await openFringes(page);
    const before = await chroma(page, true);
    expect(before.purple).toBeGreaterThan(0.08);
    expect(before.green).toBeGreaterThan(0.04);

    await openSection(page, 'Edge Fringing');
    await setValue(page, 'Purple fringes', '100');
    await expect.poll(async () => (await chroma(page, false)).purple, { timeout: 20_000 }).toBeLessThan(before.purple * 0.4);
    const purpleOnly = await chroma(page, false);
    // The green rim is not touched by the purple band, and the patch not at all.
    expect(Math.abs(purpleOnly.green - before.green)).toBeLessThan(0.005);
    expect(purpleOnly.patchMoved).toBe(0);

    await setValue(page, 'Green fringes', '100');
    await expect.poll(async () => (await chroma(page, false)).green, { timeout: 20_000 }).toBeLessThan(before.green * 0.5);
    const both = await chroma(page, false);
    expect(both.patchMoved).toBe(0);
    expect(both.patch).toBeCloseTo(before.patch, 6);
    console.log(
      `defringe e2e: purple rim chroma ${before.purple.toFixed(4)} -> ${both.purple.toFixed(4)}, green rim ${before.green.toFixed(4)} -> ${both.green.toFixed(4)}, patch ${before.patch.toFixed(4)} -> ${both.patch.toFixed(4)}`,
    );

    // A hue range that leaves the rim's hue out takes nothing from it.
    await setValue(page, 'Purple hue', '250');
    await setValue(page, 'Purple width', '10');
    await expect.poll(async () => (await chroma(page, false)).purple, { timeout: 20_000 }).toBeGreaterThan(before.purple * 0.95);
    expect(await harnessSteps(page)).toEqual(['Purple fringes +100', 'Green fringes +100', 'Purple hue +250', 'Purple width +10']);

    // The eye: the photo as it would be without Defringe.
    await setValue(page, 'Purple hue', '300');
    await setValue(page, 'Purple width', '60');
    await expect.poll(async () => (await chroma(page, false)).purple, { timeout: 20_000 }).toBeLessThan(before.purple * 0.4);
    const region = edits(page).getByRole('region', { name: 'Edge Fringing', exact: true });
    await expect(region).toHaveAttribute('data-in-use', 'true');
    await region.getByRole('button', { name: 'Hide Edge Fringing', exact: true }).click();
    await expect.poll(async () => (await chroma(page, false)).purple, { timeout: 20_000 }).toBeGreaterThan(before.purple * 0.95);
  });

  test('the picker sets the hue from a clicked fringe, and a grey spot sets nothing', async ({ page }) => {
    await openFringes(page);
    const box = await photoBox(page);
    await openSection(page, 'Edge Fringing');
    const pick = edits(page).getByRole('button', { name: 'Pick a fringe', exact: true });
    await expect(pick).toHaveAttribute('aria-pressed', 'false');
    // The white sky has no hue: the picker ends and nothing is set (the
    // app's toast says why; the harness shows no toasts).
    await pick.click();
    await expect(pick).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('range-picker-hint')).toHaveText('Click a coloured fringe · Esc to cancel');
    await clickPhoto(page, box, { x: 0.5, y: 0.2 });
    await expect(pick).toHaveAttribute('aria-pressed', 'false');
    await page.waitForTimeout(500);
    expect(await harnessSteps(page)).toEqual([]);
    // The purple rim: its hue, and Purple fringes on.
    await pick.click();
    await clickPhoto(page, box, { x: 0.5, y: (EDGE + RIM / 2) / H });
    await expect.poll(() => harnessSteps(page), { timeout: 15_000 }).toEqual(['Purple fringes: picked']);
    const hue = Number(await edits(page).getByLabel('Purple hue value', { exact: true }).inputValue());
    expect(hue).toBeGreaterThan(270);
    expect(hue).toBeLessThan(330);
    await expect(edits(page).getByLabel('Purple fringes value', { exact: true })).toHaveValue('60');
    // Escape ends the picker without a step.
    await pick.click();
    await page.keyboard.press('Escape');
    await expect(pick).toHaveAttribute('aria-pressed', 'false');
    expect(await harnessSteps(page)).toEqual(['Purple fringes: picked']);
  });
});
