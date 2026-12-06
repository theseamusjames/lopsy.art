import { readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from './test';
import { openControl, openTool } from './edit-panel';
import { renderCount } from './screen-pictures';

/**
 * The Edit panel's Lens corrections and the sample files, shared by
 * edit-lens.spec.ts (what lens corrections do) and edit-lens-cost.spec.ts
 * (what they cost, on the machine's GPU).
 */

const dir = process.env.LOPSY_DNG_CAMERA_SAMPLES;
export const q2 = dir && existsSync(join(dir, 'Leica-Q2.dng')) ? join(dir, 'Leica-Q2.dng') : null;
export const Q2_SKIP = 'Set LOPSY_DNG_CAMERA_SAMPLES to the folder with Leica-Q2.dng to run this test';
export const Q2_OWN = { width: 8368, height: 5584 };

export const lensSamples = process.env.LOPSY_DNG_LENS_SAMPLES;
export const LENS_SAMPLES_SKIP = 'Set LOPSY_DNG_LENS_SAMPLES to a folder with a DNG whose lens data includes a gain map to run this test';
export const FALLOFF = 'light fall-off';

export function edits(page: Page) {
  return page.getByRole('complementary', { name: 'Edits' });
}

/** Shows the tool's group on the rail and opens the tool (edit-panel.ts). */
export async function openSection(page: Page, title: string): Promise<void> {
  await openTool(page, title);
}

export function lensSwitch(page: Page) {
  return edits(page).getByRole('checkbox', { name: 'Use the photo’s lens data' });
}

export async function setValue(page: Page, label: string, value: string): Promise<void> {
  await openControl(page, label);
  const readout = edits(page).getByLabel(`${label} value`, { exact: true }).first();
  await readout.fill(value);
  await readout.press('Enter');
}

/** The engine's lens resamples of the photo's layer so far (render-counts.ts); null on a build that does not count them. */
export const lensResamples = (page: Page): Promise<number | null> => renderCount(page, 'lensResamples');

/** The slider named `name` in `section`, scrolled into view, and a point on its track at a share of its width. */
export async function sliderTrack(page: Page, section: string, name: string): Promise<{ at: (share: number) => { x: number; y: number }; slider: ReturnType<typeof edits> }> {
  await openSection(page, section);
  const slider = edits(page).getByRole('slider', { name, exact: true });
  await slider.scrollIntoViewIfNeeded();
  const box = await slider.boundingBox();
  if (!box) throw new Error(`no ${name} slider`);
  return { at: (share) => ({ x: box.x + box.width * share, y: box.y + box.height / 2 }), slider };
}

/** The DNG files in `dir`, by name. */
export function dngFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((name: string) => /\.dng$/i.test(name))
    .sort()
    .map((name: string) => join(dir, name));
}

/** The Lens switch's note (its accessible description), once the photo's lens data is known. */
export async function lensNote(page: Page): Promise<string> {
  const read = () =>
    lensSwitch(page).evaluate((el) => {
      const id = el.getAttribute('aria-describedby');
      return id ? (document.getElementById(id)?.textContent ?? '') : '';
    });
  await expect.poll(read, { timeout: 30_000 }).not.toBe('');
  return read();
}
