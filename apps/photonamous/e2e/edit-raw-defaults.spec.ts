import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from './test';
import { harnessSteps, imageStats, openGeneratedImage, openHarness, settledPreview, waitForPreview, waitForReady } from './harness';

/**
 * A RAW photo opens with sharpening and noise reduction for its ISO
 * (photos-core `detail-defaults.ts`): Sharpen, Edges only, Noise and Color
 * noise show the photo's own values, the section is not in use with them,
 * a double-click on a slider and the section's Reset go back to them, the
 * section's eye shows the photo with none at all, and an export has them.
 * A photo that is not RAW opens with none.
 *
 * The harness's photo has no ISO unless the page is opened with one
 * (`openHarness(page, { iso })`); without it a RAW takes the first row.
 * The RAW cases read a real RAF from LOPSY_RAF_SAMPLES and are skipped
 * without it.
 */

const samples = process.env.LOPSY_RAF_SAMPLES;
const raf = (() => {
  if (!samples || !existsSync(samples)) return null;
  const name = readdirSync(samples)
    .filter((f) => /\.raf$/i.test(f))
    .sort()[0];
  return name ? join(samples, name) : null;
})();
const RAF_SKIP = 'Set LOPSY_RAF_SAMPLES to a directory of RAF files to run this test';

const SECTION = 'Sharpness & noise';
const FOUR = ['Sharpen', 'Edges only', 'Noise', 'Color noise'] as const;

function edits(page: Page) {
  return page.getByRole('complementary', { name: 'Edits' });
}

function section(page: Page) {
  return edits(page).getByRole('region', { name: SECTION, exact: true });
}

function readout(page: Page, label: string) {
  return edits(page).getByLabel(`${label} value`, { exact: true });
}

async function openSection(page: Page): Promise<void> {
  const button = edits(page).getByRole('button', { name: SECTION, exact: true });
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
}

async function setValue(page: Page, label: string, value: string): Promise<void> {
  const field = readout(page, label);
  await field.fill(value);
  await field.press('Enter');
}

/** Opens the RAF, held on its working image, at `iso` (or with no ISO), with the section open. */
async function openRaf(page: Page, iso?: number): Promise<void> {
  await openHarness(page, { fullSize: 'held', ...(iso !== undefined ? { iso } : {}) });
  await page.getByTestId('harness-file').setInputFiles(raf ?? '');
  await waitForReady(page, 150_000);
  await openSection(page);
}

async function expectFour(page: Page, values: readonly [string, string, string, string]): Promise<void> {
  for (const [i, label] of FOUR.entries()) await expect(readout(page, label), label).toHaveValue(values[i] ?? '');
}

async function expectNotInUse(page: Page): Promise<void> {
  await expect(section(page)).toHaveAttribute('data-in-use', 'false');
  await expect(section(page).getByRole('heading')).toHaveText(SECTION);
  await expect(section(page).getByRole('button', { name: `Reset ${SECTION}` })).toBeDisabled();
}

/**
 * A hash of the exact picture the Edit view renders (the screen engine's read: linear floats before the output
 * step), once the screen has nothing left to draw and two reads agree.
 */
async function renderHash(page: Page): Promise<string> {
  await page.waitForFunction(() => window.__photonamousScreenEngine?.isScreenCurrent() === true, undefined, { timeout: 120_000 });
  const read = () =>
    page.evaluate(async () => {
      const rendered = await window.__photonamousScreenEngine?.readRendered();
      if (!rendered || rendered.kind !== 'linear-f32') throw new Error('no linear render to read');
      const words = new Uint32Array(rendered.pixels.buffer, rendered.pixels.byteOffset, rendered.pixels.length);
      let h = 0x811c9dc5;
      let k = 0x9747b28c;
      for (let i = 0; i < words.length; i++) {
        const w = words[i] ?? 0;
        h = Math.imul(h ^ w, 0x01000193) ^ (h >>> 15);
        k = Math.imul(k ^ (w >>> 7), 0x85ebca6b) + i;
      }
      return `${rendered.width}x${rendered.height}:${(h >>> 0).toString(16)}${(k >>> 0).toString(16)}`;
    });
  let last = await read();
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(150);
    const next = await read();
    if (next === last) return next;
    last = next;
  }
  throw new Error(`the render did not settle (${last})`);
}

/** The render once it is no longer `previous` (an edit reaches the engine on the Edit view's next render). */
async function changedHash(page: Page, previous: string): Promise<string> {
  await expect.poll(() => renderHash(page), { timeout: 60_000 }).not.toBe(previous);
  return renderHash(page);
}

async function expectHash(page: Page, expected: string): Promise<void> {
  await expect.poll(() => renderHash(page), { timeout: 60_000 }).toBe(expected);
}

/** The open photo with its current edit through the export renderer (the app's Export), as a small PNG: its SHA-256 and mean. */
async function exported(page: Page): Promise<{ hash: string; mean: number }> {
  const hash = await page.evaluate(async () => {
    const run = window.__photosHarnessExport;
    if (!run) throw new Error('no export hook');
    const blob = await run({ format: 'png', pngDepth: 8, size: { mode: 'long', px: 1024 }, metadata: 'none' });
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
    window.__photosHarness?.exports.push({ blob, fileName: 'raw-defaults.png' });
    return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
  });
  const count = await page.evaluate(() => window.__photosHarness?.exports.length ?? 0);
  const stats = await imageStats(page, { kind: 'export', index: count - 1 });
  return { hash, mean: stats.mean };
}

declare global {
  interface Window {
    __photosHarnessExport?: (settings: Record<string, unknown>) => Promise<Blob>;
    __photonamousScreenEngine?: {
      readRendered: () => Promise<{ kind: string; width: number; height: number; pixels: Float32Array } | null>;
      isScreenCurrent: () => boolean;
    };
  }
}

test.describe('a RAW photo opens with sharpening and noise reduction for its ISO', () => {
  test.skip(!raf, RAF_SKIP);
  test.setTimeout(12 * 60_000);

  test('the sliders show the defaults for no ISO, ISO 3200 and ISO 25600, and the section is not in use', async ({ page }) => {
    for (const [iso, values] of [
      [undefined, ['40', '0', '0', '25']],
      [3200, ['35', '30', '15', '40']],
      [25600, ['30', '60', '30', '60']],
    ] as const) {
      await openRaf(page, iso);
      await expectFour(page, values);
      await expectNotInUse(page);
      expect(await harnessSteps(page), `nothing was written on opening (ISO ${iso ?? 'unknown'})`).toEqual([]);
    }
  });

  test('a moved slider puts the section in use; a double-click and Reset return to the photo’s defaults', async ({ page }) => {
    await openRaf(page);
    const opened = await renderHash(page);

    await setValue(page, 'Sharpen', '60');
    await expect(readout(page, 'Sharpen')).toHaveValue('60');
    await expect(section(page)).toHaveAttribute('data-in-use', 'true');
    await expect(section(page).getByRole('heading')).toHaveText(`${SECTION}, in use`);
    await expect(section(page).getByRole('button', { name: `Reset ${SECTION}` })).toBeEnabled();
    await changedHash(page, opened);

    // The slider's double-click (on its label, which a press on the track would move first) is the photo's default.
    await section(page).getByText('Sharpen', { exact: true }).dblclick();
    await expect(readout(page, 'Sharpen')).toHaveValue('40');
    await expectNotInUse(page);
    await expectHash(page, opened);

    // Two sliders moved, one of them to 0, and the section's Reset puts both back.
    await setValue(page, 'Noise', '50');
    await setValue(page, 'Color noise', '0');
    await expectFour(page, ['40', '0', '50', '0']);
    await expect(section(page)).toHaveAttribute('data-in-use', 'true');
    await changedHash(page, opened);
    await section(page).getByRole('button', { name: `Reset ${SECTION}` }).click();
    await expectFour(page, ['40', '0', '0', '25']);
    await expectNotInUse(page);
    await expectHash(page, opened);

    expect(await harnessSteps(page)).toEqual(['Sharpen +60', 'Sharpen +40', 'Noise reduction +50', 'Color noise reduction 0', `Reset ${SECTION}`]);
  });

  test('the section’s eye shows the photo without any sharpening or noise reduction, and the edit keeps its defaults', async ({ page }) => {
    await openRaf(page);
    const opened = await renderHash(page);

    const eye = edits(page).getByRole('button', { name: `Hide ${SECTION}`, exact: true });
    await eye.click();
    await expect(eye).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('hidden-badge')).toHaveText(`Without ${SECTION}`);
    const hidden = await changedHash(page, opened);
    expect(await harnessSteps(page), 'the eye changes what is shown, not the edit').toEqual([]);
    await eye.click();
    await expect(eye).toHaveAttribute('aria-pressed', 'false');
    await expectHash(page, opened);
    await expectFour(page, ['40', '0', '0', '25']);

    // What the eye showed is the photo with all four at 0.
    for (const label of FOUR) await setValue(page, label, '0');
    await expectFour(page, ['0', '0', '0', '0']);
    await expectHash(page, hidden);
    expect(await harnessSteps(page)).toEqual(['Sharpen 0', 'Color noise reduction 0']);
  });

  test('an export has the defaults: it differs from the photo with all four at 0, and setting them back by hand makes the same file', async ({ page }) => {
    await openRaf(page);
    // The Edit view's preview of the photo as it opened.
    await waitForPreview(page, 0, 3 * 60_000);
    const preview = await imageStats(page, { kind: 'preview', index: await settledPreview(page, 0), which: 'screen' });
    const opened = await exported(page);

    for (const label of FOUR) await setValue(page, label, '0');
    await expectFour(page, ['0', '0', '0', '0']);
    const none = await exported(page);
    expect(none.hash, 'the export without sharpening or noise reduction is another picture').not.toBe(opened.hash);

    // Typed back to the values the photo opened with, the sliders follow the photo again: the same file.
    await setValue(page, 'Sharpen', '40');
    await setValue(page, 'Color noise', '25');
    await expectNotInUse(page);
    const back = await exported(page);
    expect(back.hash).toBe(opened.hash);

    // The same picture as the screen's, as far as the sizes allow: the Edit view's preview of it is as bright.
    expect(Math.abs(preview.mean - opened.mean), `preview ${preview.mean}, export ${opened.mean}`).toBeLessThan(3);
  });
});

test('a photo that is not RAW opens with no sharpening or noise reduction, and its eye changes nothing', async ({ page }) => {
  await openHarness(page, { fullSize: 'held', iso: 3200 });
  await openGeneratedImage(page, 900, 600);
  await waitForReady(page);
  await openSection(page);
  await expectFour(page, ['0', '0', '0', '0']);
  await expectNotInUse(page);
  const opened = await renderHash(page);
  const eye = edits(page).getByRole('button', { name: `Hide ${SECTION}`, exact: true });
  await eye.click();
  await expect(eye).toHaveAttribute('aria-pressed', 'true');
  // A few frames for a render the eye would have asked for: there is none to make.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await renderHash(page)).toBe(opened);
  await eye.click();
  expect(await harnessSteps(page)).toEqual([]);
});
