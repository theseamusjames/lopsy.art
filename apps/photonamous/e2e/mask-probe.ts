import { expect, type Page } from './test';
import { openHarness } from './harness';

/**
 * Reading a mask off the Edit view's canvas, for the mask specs: where the
 * photo is, its colour at points on it, and how strongly the selected
 * mask's red lies over them; and test pictures of exact regions.
 */

/** A point on the photo as fractions of its width and height, as it is shown. */
export interface PhotoPoint {
  readonly x: number;
  readonly y: number;
}

export interface Rgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

/** Where the photo is in the canvas, in CSS pixels from the canvas's top-left. */
export interface PhotoBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** A rectangle of one colour in a test picture, in fractions of its width and height. */
export interface Region {
  readonly color: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export const NONE: Rgb = { r: 0, g: 0, b: 0 };
export const luma = (c: Rgb): number => (c.r + c.g + c.b) / 3;
/** The mask's red over the photo: the red channel well above green and blue (an orange's own red is not this far above its blue). */
export const isRed = (c: Rgb): boolean => c.r - c.g > 60 && c.r - c.b > 60 && c.g < 150;

/**
 * Opens test pictures in the harness, drawn in the page and opened as PNGs
 * so every region is one exact colour: one per name, all alike. The first
 * is the one the Edit view opens.
 */
export async function openPictures(page: Page, regions: readonly Region[], options: { readonly width?: number; readonly height?: number; readonly names?: readonly string[]; readonly isHeld?: boolean } = {}): Promise<void> {
  await openHarness(page, options.isHeld ? { fullSize: 'held' } : {});
  await page.evaluate(
    async ({ regions, width, height, names }) => {
      const transfer = new DataTransfer();
      for (const name of names) {
        const canvas = new OffscreenCanvas(width, height);
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('no 2d context');
        for (const r of regions) {
          ctx.fillStyle = r.color;
          ctx.fillRect(Math.round(r.x * width), Math.round(r.y * height), Math.round(r.width * width), Math.round(r.height * height));
        }
        const blob = await canvas.convertToBlob({ type: 'image/png' });
        transfer.items.add(new File([blob], name, { type: 'image/png' }));
      }
      const input = document.querySelector<HTMLInputElement>('[data-testid="harness-file"]');
      if (!input) throw new Error('no file input');
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    },
    { regions, width: options.width ?? 480, height: options.height ?? 360, names: options.names ?? ['regions.png'] },
  );
}

/** The canvas as shown, decoded by the browser: each point's colour (the mean of a 5 × 5 patch), and the photo's box when none is given. */
export async function probe(page: Page, points: readonly PhotoPoint[], known?: PhotoBox): Promise<{ box: PhotoBox; colours: Rgb[] }> {
  const canvas = page.getByTestId('edit-canvas');
  const png = await canvas.screenshot();
  const cssWidth = (await canvas.boundingBox())?.width ?? 1;
  return page.evaluate(
    async ({ base64, points, cssWidth, known }) => {
      const blob = new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'image/png' });
      const bitmap = await createImageBitmap(blob);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      ctx.drawImage(bitmap, 0, 0);
      const { width, height } = bitmap;
      const data = ctx.getImageData(0, 0, width, height).data;
      const at = (x: number, y: number) => 4 * (y * width + x);
      const scale = width / cssWidth;
      let box = known;
      if (!box) {
        // The stage, inside the focus ring at its edge.
        const corner = at(8, 8);
        const bg = [data[corner] ?? 0, data[corner + 1] ?? 0, data[corner + 2] ?? 0];
        const isPhoto = (x: number, y: number) => {
          const i = at(x, y);
          return [0, 1, 2].some((k) => Math.abs((data[i + k] ?? 0) - (bg[k] ?? 0)) > 16);
        };
        const rows: number[] = [];
        for (let y = 4; y < height - 4; y++) {
          let n = 0;
          for (let x = 4; x < width - 4; x += 2) if (isPhoto(x, y)) n++;
          if (n > width / 8) rows.push(y);
        }
        const cols: number[] = [];
        for (let x = 4; x < width - 4; x++) {
          let n = 0;
          for (let y = 4; y < height - 4; y += 2) if (isPhoto(x, y)) n++;
          if (n > height / 8) cols.push(x);
        }
        if (rows.length === 0 || cols.length === 0) throw new Error('no photo on the canvas');
        const left = cols[0] ?? 0;
        const top = rows[0] ?? 0;
        box = { left: left / scale, top: top / scale, width: ((cols.at(-1) ?? 0) - left + 1) / scale, height: ((rows.at(-1) ?? 0) - top + 1) / scale };
      }
      const b = box;
      const colours = points.map((p) => {
        const cx = Math.round((b.left + p.x * b.width) * scale);
        const cy = Math.round((b.top + p.y * b.height) * scale);
        const sum = [0, 0, 0];
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const i = at(Math.min(width - 1, Math.max(0, cx + dx)), Math.min(height - 1, Math.max(0, cy + dy)));
            for (let k = 0; k < 3; k++) sum[k] = (sum[k] ?? 0) + (data[i + k] ?? 0);
          }
        }
        return { r: (sum[0] ?? 0) / 25, g: (sum[1] ?? 0) / 25, b: (sum[2] ?? 0) / 25 };
      });
      return { box: b, colours };
    },
    { base64: png.toString('base64'), points, cssWidth, known },
  );
}

/**
 * Where the photo is, found while nothing is drawn over it: a picker's
 * hint over the canvas would be taken for photo. The pointer leaves the
 * photo first, so the pixel readout is not over it either.
 */
export async function photoBox(page: Page): Promise<PhotoBox> {
  await page.mouse.move(2, 2);
  return (await probe(page, [])).box;
}

/** The colour at each point, the pointer off the photo. */
export async function coloursAt(page: Page, box: PhotoBox, points: readonly PhotoPoint[]): Promise<Rgb[]> {
  await page.mouse.move(2, 2);
  return (await probe(page, points, box)).colours;
}

/**
 * How strongly the mask's red lies over each point, 0..1, against the
 * photo's own colours there (`plain`, read with no red over it): the
 * overlay takes the photo halfway to (255, 25, 25) where the mask is 1, so
 * the fall of green and blue under it, over their distance from 25, is
 * half the mask. For a photo the edit has not changed since `plain`.
 * The pointer leaves the photo first, unless it is dragging something.
 */
export async function strengthsAt(
  page: Page,
  box: PhotoBox,
  points: readonly PhotoPoint[],
  plain: readonly Rgb[],
  options: { readonly isPointerKept?: boolean } = {},
): Promise<number[]> {
  const now = options.isPointerKept ? (await probe(page, points, box)).colours : await coloursAt(page, box, points);
  return now.map((c, i) => {
    const p = plain[i] ?? NONE;
    const strength = (p.g + p.b - (c.g + c.b)) / (p.g + p.b - 51) / 0.5;
    return Math.round(Math.min(1.2, Math.max(-0.2, strength)) * 100) / 100;
  });
}

/** Which points the mask covers (more than half). */
export async function coveredAt(page: Page, box: PhotoBox, points: readonly PhotoPoint[], plain: readonly Rgb[]): Promise<boolean[]> {
  return (await strengthsAt(page, box, points, plain)).map((m) => m > 0.5);
}

/** The client position of a point on the photo. */
export async function clientAt(page: Page, box: PhotoBox, p: PhotoPoint): Promise<{ x: number; y: number }> {
  const canvas = await page.getByTestId('edit-canvas').boundingBox();
  if (!canvas) throw new Error('no canvas');
  return { x: canvas.x + box.left + p.x * box.width, y: canvas.y + box.top + p.y * box.height };
}

export async function clickPhoto(page: Page, box: PhotoBox, p: PhotoPoint): Promise<void> {
  const at = await clientAt(page, box, p);
  await page.mouse.click(at.x, at.y);
}

/** Show mask (O), from the photo. */
export async function toggleShowMask(page: Page): Promise<void> {
  await page.getByRole('group', { name: 'Photo' }).focus();
  await page.keyboard.press('o');
}

/** Waits until the red that shows for a moment after a change of shape has gone. */
export async function expectNoRedAt(page: Page, box: PhotoBox, at: PhotoPoint): Promise<void> {
  await expect.poll(async () => isRed((await coloursAt(page, box, [at]))[0] ?? NONE), { timeout: 15_000 }).toBe(false);
}
