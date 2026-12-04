import { expect, test, type Page } from './test';
import { harnessSteps as steps, waitForPreview, waitForReady } from './harness';
import { maskHeading, maskPanel, newMask, setMaskValue } from './masks';
import {
  NONE,
  clickPhoto,
  clientAt,
  coloursAt,
  coveredAt,
  expectNoRedAt,
  luma,
  openPictures,
  photoBox,
  strengthsAt,
  toggleShowMask,
  type PhotoBox,
  type PhotoPoint,
  type Region,
  type Rgb,
} from './mask-probe';
import { toFramed, type Rect } from '../src/engine/crop';
import { geometryCrop } from '../src/engine/perspective';
import { loadEngineForTests } from '../src/engine/engine-for-tests';

// The frame geometry this spec works out is the engine's (lopsy_core::frame_geometry): its module, in Node.
await loadEngineForTests();

/**
 * Masks made of several components (app-design section 3): the list in an
 * open mask, how each combines, and what the photo shows. The test picture
 * is drawn in the page, every region one exact colour: a bright grey top
 * left, a dark grey top right, and along the bottom an orange third, a blue
 * third and another orange third.
 */
const BRIGHT = '#d8d8d8';
const DARK = '#484848';
const ORANGE = '#d06020';
const BLUE = '#2f5fd0';
const PICTURE: readonly Region[] = [
  { color: BRIGHT, x: 0, y: 0, width: 0.5, height: 0.5 },
  { color: DARK, x: 0.5, y: 0, width: 0.5, height: 0.5 },
  { color: ORANGE, x: 0, y: 0.5, width: 1 / 3, height: 0.5 },
  { color: BLUE, x: 1 / 3, y: 0.5, width: 1 / 3, height: 0.5 },
  { color: ORANGE, x: 2 / 3, y: 0.5, width: 1 / 3 + 0.01, height: 0.5 },
];

const TOP_LEFT = { x: 0.25, y: 0.15 };
const TOP_RIGHT = { x: 0.75, y: 0.15 };
const ORANGE_LEFT = { x: 0.15, y: 0.8 };
const BLUE_MIDDLE = { x: 0.5, y: 0.8 };
const ORANGE_RIGHT = { x: 0.85, y: 0.8 };
const REGIONS = [TOP_LEFT, TOP_RIGHT, ORANGE_LEFT, BLUE_MIDDLE, ORANGE_RIGHT];

interface Opened {
  readonly box: PhotoBox;
  /** The photo's colours at REGIONS, with nothing over it. */
  readonly plain: Rgb[];
}

/** The picture open (as `names`, the first shown), its box and plain colours read, and the Mask panel open. */
async function openPicture(page: Page, options: { readonly names?: readonly string[]; readonly width?: number; readonly height?: number; readonly isHeld?: boolean } = {}): Promise<Opened> {
  await openPictures(page, PICTURE, options);
  await waitForReady(page);
  await waitForPreview(page, 0);
  const box = await photoBox(page);
  const plain = await coloursAt(page, box, REGIONS);
  await page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Mask', exact: true }).click();
  return { box, plain };
}

/** Which of REGIONS the selected mask covers, read with Show mask on (`plain`: the colours there with nothing over them). */
async function covered(page: Page, opened: Opened, points: readonly PhotoPoint[] = REGIONS, plain: readonly Rgb[] = opened.plain): Promise<boolean[]> {
  return coveredAt(page, opened.box, points, plain);
}

function list(page: Page, mask = 'Mask 1') {
  return maskPanel(page).getByRole('list', { name: `${mask} components` });
}

async function addToMask(page: Page, kind: 'Linear' | 'Radial' | 'Brush' | 'Brightness range' | 'Color range'): Promise<void> {
  await maskPanel(page).getByRole('button', { name: 'Add to mask', exact: true }).click();
  await page.getByRole('menu', { name: 'Add to mask' }).getByRole('menuitem', { name: new RegExp(`^${kind}`) }).click();
}

async function setOp(page: Page, component: string, op: 'Add' | 'Subtract' | 'Intersect'): Promise<void> {
  await maskPanel(page).getByRole('button', { name: new RegExp(`^How ${component} combines`) }).click();
  await page.getByRole('menu', { name: `How ${component} combines` }).getByRole('menuitem', { name: new RegExp(`^${op}`) }).click();
}

async function selectComponent(page: Page, name: string): Promise<void> {
  await list(page).getByRole('button', { name, exact: true }).click();
}

/** Types into the selected linear or radial component's Position sliders, opening them first. */
async function setPosition(page: Page, values: Readonly<Record<string, string>>): Promise<void> {
  const disclosure = maskPanel(page).getByRole('button', { name: 'Position', exact: true });
  if ((await disclosure.getAttribute('aria-expanded')) !== 'true') await disclosure.click();
  for (const [label, value] of Object.entries(values)) {
    const field = page.getByRole('group', { name: 'Mask 1 position' }).getByLabel(`${label} value`, { exact: true });
    await field.fill(value);
    await field.press('Enter');
  }
}

async function setBrushSize(page: Page, value: string): Promise<void> {
  const field = page.getByRole('group', { name: 'Mask 1 brush' }).getByLabel('Size value', { exact: true });
  await field.fill(value);
  await field.press('Enter');
}

/** One stroke from `from` to `to` (a dot when they are the same), then the pointer leaves the photo. */
async function paint(page: Page, box: PhotoBox, from: PhotoPoint, to: PhotoPoint = from): Promise<void> {
  const a = await clientAt(page, box, from);
  const b = await clientAt(page, box, to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  if (from !== to) await page.mouse.move(b.x, b.y, { steps: 20 });
  await page.mouse.up();
  await page.mouse.move(2, 2);
}

interface StoredComponent {
  readonly kind: string;
  readonly op: string;
  readonly strokes?: readonly { readonly p: readonly number[] }[];
  readonly range?: Readonly<Record<string, number>>;
  readonly geometry?: Readonly<Record<string, number>>;
}

/** Each live mask's components, as the recipe the harness holds has them. */
async function masksOf(page: Page): Promise<StoredComponent[][]> {
  return page.evaluate(() => {
    const recipe = window.__photosHarness?.recipe as { areas?: Record<string, { components: StoredComponent[] }> } | null | undefined;
    return Object.entries(recipe?.areas ?? {})
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([, area]) => area.components.map((c) => ({ kind: c.kind, op: c.op, strokes: c.strokes?.map((s) => ({ p: [...s.p] })), range: c.range, geometry: c.geometry })));
  });
}

const kindsAndOps = (components: readonly StoredComponent[] | undefined) => (components ?? []).map((c) => `${c.kind}:${c.op}`);

/** The Mask panel open with Mask 1 open in it: after another photo is opened. */
async function openFirstMask(page: Page): Promise<void> {
  if (!(await maskPanel(page).isVisible())) await page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Mask', exact: true }).click();
  const mask = maskHeading(page, 'Mask 1');
  if ((await mask.getAttribute('aria-expanded')) !== 'true') await mask.click();
}

/** Show mask on, until red shows at `at`. */
async function showMask(page: Page, opened: Opened, at: PhotoPoint): Promise<void> {
  await toggleShowMask(page);
  await expect.poll(async () => (await strengthsAt(page, opened.box, [at], [opened.plain[REGIONS.indexOf(at)] ?? NONE]))[0] ?? 0).toBeGreaterThan(0.5);
}

/**
 * An ellipse over most of the photo with a hard edge, less a brush stroke
 * across it a third of the way down: the mask several tests start from.
 * Points: on the stroke, inside the ellipse off it, the blue inside the
 * ellipse, a corner outside it.
 */
const ON_STROKE = { x: 0.3, y: 0.3 };
const OFF_STROKE = { x: 0.25, y: 0.42 };
const INSIDE_BLUE = { x: 0.5, y: 0.75 };
const CORNER = { x: 0.03, y: 0.03 };
const ELLIPSE_POINTS = [ON_STROKE, OFF_STROKE, INSIDE_BLUE, CORNER];
/** The left orange well outside the ellipse. */
const OUTSIDE_ORANGE = { x: 0.08, y: 0.92 };

async function radialLessBrush(page: Page, opened: Opened): Promise<void> {
  await newMask(page, 'Radial');
  await setPosition(page, { Width: '90', Height: '90', Feather: '0' });
  await addToMask(page, 'Brush');
  await expect(list(page).getByRole('button', { name: 'Brush', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await setOp(page, 'Brush', 'Subtract');
  await paint(page, opened.box, { x: 0.08, y: 0.3 }, { x: 0.92, y: 0.3 });
  await expect.poll(() => steps(page)).toContain('Mask 1: brush stroke');
}

/**
 * Framing moves every point of the photo: where a point of the source
 * (fractions of the unrotated picture) is shown, after the recipe's quarter
 * turn, flip, straighten and crop, as the engine lays the document out.
 */
async function shownAt(page: Page, p: PhotoPoint, size: { readonly width: number; readonly height: number }): Promise<PhotoPoint> {
  const framing = await page.evaluate(() => (window.__photosHarness?.recipe as { framing: { rotate: 0 | 90 | 180 | 270; flipH: boolean; angle: number; crop: Rect | null } }).framing);
  const turned = framing.rotate === 90 ? { x: 1 - p.y, y: p.x } : framing.rotate === 180 ? { x: 1 - p.x, y: 1 - p.y } : framing.rotate === 270 ? { x: p.y, y: 1 - p.x } : p;
  const framed = framing.flipH ? { x: 1 - turned.x, y: turned.y } : turned;
  const isQuarter = framing.rotate === 90 || framing.rotate === 270;
  const w = isQuarter ? size.height : size.width;
  const h = isQuarter ? size.width : size.height;
  const t = (framing.angle * Math.PI) / 180;
  const dx = framed.x * w - w / 2;
  const dy = framed.y * h - h / 2;
  const x = w / 2 + dx * Math.cos(t) - dy * Math.sin(t);
  const y = h / 2 + dx * Math.sin(t) + dy * Math.cos(t);
  const crop = geometryCrop(framing.crop ? toFramed(framing.crop, framing) : null, null, framing.angle, w, h) ?? { x: 0, y: 0, width: 1, height: 1 };
  return { x: (x - crop.x * w) / (crop.width * w), y: (y - crop.y * h) / (crop.height * h) };
}

/**
 * A mask of a range, a brush and a gradient: the bright grey by its
 * brightness, a dot painted on the left orange, and a gradient over the
 * photo's right quarter. The points keep clear of the edges, which
 * Straighten and the crop take away. Points in the source, and whether each is covered.
 */
const FRAMED_POINTS: readonly { readonly at: PhotoPoint; readonly region: string; readonly isCovered: boolean }[] = [
  { at: { x: 0.25, y: 0.25 }, region: BRIGHT, isCovered: true },
  { at: { x: 0.57, y: 0.25 }, region: DARK, isCovered: false },
  { at: { x: 0.82, y: 0.25 }, region: DARK, isCovered: true },
  { at: { x: 0.167, y: 0.75 }, region: ORANGE, isCovered: true },
  { at: { x: 0.3, y: 0.6 }, region: ORANGE, isCovered: false },
  { at: { x: 0.45, y: 0.75 }, region: BLUE, isCovered: false },
  { at: { x: 0.82, y: 0.75 }, region: ORANGE, isCovered: true },
];

async function rangeBrushGradient(page: Page, opened: Opened): Promise<void> {
  await newMask(page, 'Brightness range');
  await clickPhoto(page, opened.box, TOP_LEFT);
  await expect.poll(() => steps(page)).toContain('Mask 1: pick brightness');
  await addToMask(page, 'Brush');
  await setBrushSize(page, '20');
  await paint(page, opened.box, { x: 0.167, y: 0.75 });
  await addToMask(page, 'Linear');
  await setPosition(page, { 'Start X': '75', 'Start Y': '50', 'End X': '60', 'End Y': '50' });
  await expect.poll(async () => kindsAndOps((await masksOf(page))[0])).toEqual(['brightness:add', 'brush:add', 'linear:add']);
  // The range selected: no handles or brush ring over the photo.
  await selectComponent(page, 'Brightness range');
}

function hexRgb(hex: string): Rgb {
  return { r: parseInt(hex.slice(1, 3), 16), g: parseInt(hex.slice(3, 5), 16), b: parseInt(hex.slice(5, 7), 16) };
}

/**
 * Checks the mask of `rangeBrushGradient` as framed now: each point, where
 * the framing has taken it, is the region it was (which checks where it is
 * shown) and covered as it was.
 */
async function expectFramedMask(page: Page, size: { readonly width: number; readonly height: number }, label: string): Promise<void> {
  // The framing's new layout drawn: the photo's box the same twice over.
  await expect.poll(() => page.evaluate(() => window.__photonamousScreenEngine?.isScreenCurrent?.() ?? false)).toBe(true);
  let box = await photoBox(page);
  await expect
    .poll(async () => {
      const again = await photoBox(page);
      const isSame = JSON.stringify(again) === JSON.stringify(box);
      box = again;
      return isSame;
    })
    .toBe(true);
  const points = await Promise.all(FRAMED_POINTS.map((p) => shownAt(page, p.at, size)));
  // The red that shows for a moment after a change has gone before the photo's own colours are read.
  await expectNoRedAt(page, box, points[0] ?? TOP_LEFT);
  const plain = await coloursAt(page, box, points);
  plain.forEach((c, i) => {
    const want = hexRgb(FRAMED_POINTS[i]?.region ?? '#000000');
    expect(Math.abs(c.r - want.r) + Math.abs(c.g - want.g) + Math.abs(c.b - want.b), `${label}: point ${i} shows its region`).toBeLessThan(30);
  });
  await toggleShowMask(page);
  await expect
    .poll(() => coveredAt(page, box, points, plain), { message: `${label}: what the mask covers` })
    .toEqual(FRAMED_POINTS.map((p) => p.isCovered));
  await toggleShowMask(page);
  await expectNoRedAt(page, box, points[0] ?? TOP_LEFT);
}

test.describe('Combined masks', () => {
  test('a gradient kept to a brightness range covers only the bright part under it', async ({ page }) => {
    const opened = await openPicture(page);
    await newMask(page, 'Linear');
    await showMask(page, opened, TOP_LEFT);
    // The gradient alone: the top of the photo, bright and dark alike.
    await expect.poll(() => covered(page, opened)).toEqual([true, true, false, false, false]);

    await addToMask(page, 'Brightness range');
    await expect(page.getByTestId('range-picker')).toBeVisible();
    await clickPhoto(page, opened.box, TOP_LEFT);
    // Added: the bright grey as well (all of it is above the gradient's start anyway). How it combines is changed
    // at once, before the pick may have answered: both are kept.
    await expect.poll(() => covered(page, opened)).toEqual([true, true, false, false, false]);
    await setOp(page, 'Brightness range', 'Intersect');
    await expect.poll(() => covered(page, opened)).toEqual([true, false, false, false, false]);
    expect([...(await steps(page))].sort()).toEqual(['Add linear mask', 'Mask 1: add brightness range', 'Mask 1: brightness range intersects', 'Mask 1: pick brightness']);
    expect(kindsAndOps((await masksOf(page))[0])).toEqual(['linear:add', 'brightness:intersect']);
    await expect(list(page).getByRole('button', { name: /^How Brightness range combines: Intersect$/ })).toBeVisible();
    await expect(maskPanel(page).getByText('Linear, Brightness', { exact: true })).toBeVisible();
  });

  test('an ellipse with a brush stroke taken away is not covered where it was painted', async ({ page }) => {
    const opened = await openPicture(page);
    const plain = await coloursAt(page, opened.box, ELLIPSE_POINTS);
    await newMask(page, 'Radial');
    await setPosition(page, { Width: '90', Height: '90', Feather: '0' });
    await toggleShowMask(page);
    await expect.poll(() => covered(page, opened, ELLIPSE_POINTS, plain)).toEqual([true, true, true, false]);
    await addToMask(page, 'Brush');
    await setOp(page, 'Brush', 'Subtract');
    await paint(page, opened.box, { x: 0.08, y: 0.3 }, { x: 0.92, y: 0.3 });
    await expect.poll(() => covered(page, opened, ELLIPSE_POINTS, plain)).toEqual([false, true, true, false]);
    // The stroke went into the brush, the mask's second component.
    const [mask] = await masksOf(page);
    expect(kindsAndOps(mask)).toEqual(['radial:add', 'brush:subtract']);
    expect(mask?.[1]?.strokes).toHaveLength(1);
    expect((await steps(page)).slice(-3)).toEqual(['Mask 1: add brush', 'Mask 1: brush subtracts', 'Mask 1: brush stroke']);
  });

  test('a colour range kept to a brush stroke covers only the painted part of that colour', async ({ page }) => {
    const opened = await openPicture(page);
    await newMask(page, 'Color range');
    await clickPhoto(page, opened.box, ORANGE_LEFT);
    await toggleShowMask(page);
    await expect.poll(() => covered(page, opened)).toEqual([false, false, true, false, true]);
    await addToMask(page, 'Brush');
    await setOp(page, 'Brush', 'Intersect');
    // Nothing painted yet: nothing in common.
    await expect.poll(() => covered(page, opened)).toEqual([false, false, false, false, false]);
    await paint(page, opened.box, { x: 0.05, y: 0.8 }, { x: 0.28, y: 0.8 });
    await expect.poll(() => covered(page, opened)).toEqual([false, false, true, false, false]);
    expect(await steps(page)).toEqual(['Add color range mask', 'Mask 1: pick color', 'Mask 1: add brush', 'Mask 1: brush intersects', 'Mask 1: brush stroke']);
  });

  test('Invert, Amount, the eye, Duplicate and a further adjustment work on the whole of a combined mask', async ({ page }) => {
    const opened = await openPicture(page);
    const points = [...ELLIPSE_POINTS, OUTSIDE_ORANGE];
    const plain = await coloursAt(page, opened.box, points);
    await radialLessBrush(page, opened);
    await expectNoRedAt(page, opened.box, OFF_STROKE);

    // A further adjustment of the mask's own, Whites at their highest: the bright grey inside the mask lightens, outside it not.
    const panel = maskPanel(page);
    await panel.getByRole('button', { name: 'Add adjustment' }).click();
    await page.getByRole('menu', { name: 'Adjustments' }).getByRole('menuitem', { name: 'Whites & blacks' }).click();
    const whites = page.getByRole('group', { name: 'Mask 1 whites & blacks' }).getByLabel('Whites value', { exact: true });
    await whites.fill('100');
    await whites.press('Enter');
    await expect.poll(async () => luma((await coloursAt(page, opened.box, [OFF_STROKE]))[0] ?? NONE)).toBeGreaterThan(luma(plain[1] ?? NONE) + 8);
    expect(Math.abs(luma((await coloursAt(page, opened.box, [CORNER]))[0] ?? NONE) - luma(plain[3] ?? NONE))).toBeLessThan(3);
    await whites.fill('0');
    await whites.press('Enter');

    await setMaskValue(page, 'Mask 1', 'Exposure', '-2');
    const darkened = async () => (await coloursAt(page, opened.box, points)).map((c, i) => luma(c) < luma(plain[i] ?? NONE) - 12);
    await expect.poll(darkened).toEqual([false, true, true, false, false]);
    await panel.getByRole('button', { name: 'Invert Mask 1', exact: true }).click();
    await expectNoRedAt(page, opened.box, ON_STROKE);
    await expect.poll(darkened).toEqual([true, false, false, true, true]);
    await panel.getByRole('button', { name: 'Invert Mask 1', exact: true }).click();
    await expectNoRedAt(page, opened.box, OFF_STROKE);
    await expect.poll(darkened).toEqual([false, true, true, false, false]);
    await setMaskValue(page, 'Mask 1', 'Amount', '0');
    await expect.poll(darkened).toEqual([false, false, false, false, false]);
    await setMaskValue(page, 'Mask 1', 'Amount', '100');
    await panel.getByRole('button', { name: 'Hide Mask 1', exact: true }).click();
    await expect.poll(darkened).toEqual([false, false, false, false, false]);
    await panel.getByRole('button', { name: 'Hide Mask 1', exact: true }).click();
    await expectNoRedAt(page, opened.box, OFF_STROKE);
    await expect.poll(darkened).toEqual([false, true, true, false, false]);

    await panel.getByRole('button', { name: 'Duplicate mask', exact: true }).click();
    expect((await steps(page)).at(-1)).toBe('Duplicate Mask 1');
    await expect.poll(async () => (await masksOf(page)).length).toBe(2);
    const [first, copy] = await masksOf(page);
    expect(copy).toEqual(first);
    await expect(list(page, 'Mask 2').getByRole('listitem')).toHaveCount(2);
    await expectNoRedAt(page, opened.box, OFF_STROKE);
    await expect.poll(darkened).toEqual([false, true, true, false, false]);
  });

  test('adding, changing how a component combines and removing are each one step that undoes and redoes', async ({ page }) => {
    await openPicture(page);
    await newMask(page, 'Linear');
    const kinds = async () => kindsAndOps((await masksOf(page))[0]);
    await addToMask(page, 'Brush');
    await setOp(page, 'Brush', 'Subtract');
    await maskPanel(page).getByRole('button', { name: 'Remove Brush from Mask 1', exact: true }).click();
    expect(await steps(page)).toEqual(['Add linear mask', 'Mask 1: add brush', 'Mask 1: brush subtracts', 'Mask 1: remove brush']);
    await expect.poll(kinds).toEqual(['linear:add']);
    // The linear one is selected once the brush has gone, and has focus.
    await expect(list(page).getByRole('button', { name: 'Linear', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(list(page).getByRole('button', { name: 'Linear', exact: true })).toBeFocused();

    await page.getByRole('group', { name: 'Photo' }).focus();
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(kinds).toEqual(['linear:add', 'brush:subtract']);
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(kinds).toEqual(['linear:add', 'brush:add']);
    await expect(maskPanel(page).getByRole('button', { name: 'How Brush combines: Add' })).toBeVisible();
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(kinds).toEqual(['linear:add']);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect.poll(kinds).toEqual(['linear:add', 'brush:add']);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect.poll(kinds).toEqual(['linear:add', 'brush:subtract']);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect.poll(kinds).toEqual(['linear:add']);
  });

  test('removing the first component leaves the rest working, the next one starting the mask', async ({ page }) => {
    const opened = await openPicture(page);
    await newMask(page, 'Linear');
    await addToMask(page, 'Brush');
    await setOp(page, 'Brush', 'Subtract');
    await setBrushSize(page, '20');
    await paint(page, opened.box, BLUE_MIDDLE);
    await maskPanel(page).getByRole('button', { name: 'Remove Linear from Mask 1', exact: true }).click();
    expect((await steps(page)).at(-1)).toBe('Mask 1: remove linear');
    // The brush alone, with no menu of how it combines: it starts the mask, whatever its part says.
    await expect(list(page).getByRole('listitem')).toHaveCount(1);
    await expect(maskPanel(page).getByRole('button', { name: /^How Brush combines/ })).toHaveCount(0);
    expect(kindsAndOps((await masksOf(page))[0])).toEqual(['brush:add']);
    await toggleShowMask(page);
    await expect.poll(() => covered(page, opened)).toEqual([false, false, false, true, false]);
    // And a component added after it combines with it.
    await addToMask(page, 'Linear');
    await expect.poll(() => covered(page, opened)).toEqual([true, true, false, true, false]);
  });

  test('Copy edits with Masks, then Paste, and a preset with it, bring the combined mask to another photo', async ({ page }) => {
    const opened = await openPicture(page, { names: ['photo-1.png', 'photo-2.png', 'photo-3.png'] });
    const plain = await coloursAt(page, opened.box, ELLIPSE_POINTS);
    await radialLessBrush(page, opened);
    await toggleShowMask(page);
    const want = [false, true, true, false];
    await expect.poll(() => covered(page, opened, ELLIPSE_POINTS, plain)).toEqual(want);
    const [original] = await masksOf(page);
    // Show mask off again before the next photo, so O turns it on there whether or not the view keeps it.
    await toggleShowMask(page);

    await page.getByRole('group', { name: 'Photo' }).focus();
    await page.keyboard.press('ControlOrMeta+Shift+c');
    const dialog = page.getByRole('dialog', { name: 'Copy edits from photo-1.png' });
    await dialog.getByRole('checkbox', { name: 'Masks' }).check();
    await dialog.getByRole('button', { name: 'Copy', exact: true }).click();
    const strip = page.getByRole('navigation', { name: 'Filmstrip' });
    await strip.getByRole('button', { name: 'photo-2.png' }).click();
    await expect(strip.getByRole('button', { name: 'photo-2.png' })).toHaveAttribute('aria-current', 'true');
    await waitForReady(page);
    await expect.poll(() => masksOf(page)).toEqual([]);
    await page.getByRole('button', { name: 'Paste edits' }).click();
    await expect.poll(async () => (await masksOf(page))[0]).toEqual(original);
    await openFirstMask(page);
    await toggleShowMask(page);
    await expect.poll(() => covered(page, opened, ELLIPSE_POINTS, plain)).toEqual(want);
    await toggleShowMask(page);

    await page.getByRole('button', { name: 'Save preset…' }).click();
    await page.getByLabel('Preset name').fill('Ellipse less a stroke');
    await expect(page.getByRole('checkbox', { name: 'Masks' })).toBeChecked();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await strip.getByRole('button', { name: 'photo-3.png' }).click();
    await expect(strip.getByRole('button', { name: 'photo-3.png' })).toHaveAttribute('aria-current', 'true');
    await waitForReady(page);
    await expect.poll(() => masksOf(page)).toEqual([]);
    await page.getByRole('list', { name: 'Presets' }).getByRole('button', { name: 'Ellipse less a stroke', exact: true }).click();
    await expect.poll(async () => (await masksOf(page))[0]).toEqual(original);
    await openFirstMask(page);
    await toggleShowMask(page);
    await expect.poll(() => covered(page, opened, ELLIPSE_POINTS, plain)).toEqual(want);
  });

  test('after Rotate, Flip, Straighten and Crop a mask of a range, a brush and a gradient covers the same parts of the photo', async ({ page }) => {
    const opened = await openPicture(page);
    const size = { width: 480, height: 360 };
    await rangeBrushGradient(page, opened);
    await expectFramedMask(page, size, 'as opened');

    await page.getByRole('button', { name: 'Rotate right', exact: true }).click();
    await expect.poll(async () => (await photoBox(page)).height > (await photoBox(page)).width).toBe(true);
    await expectFramedMask(page, size, 'rotated');
    await page.getByRole('button', { name: 'Flip', exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window.__photosHarness?.recipe as { framing: { flipH: boolean } }).framing.flipH)).toBe(true);
    await expectFramedMask(page, size, 'flipped');

    await page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Edit', exact: true }).click();
    const angle = page.getByLabel('Angle value', { exact: true });
    await angle.fill('4');
    await angle.press('Enter');
    await page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Mask', exact: true }).click();
    await expectFramedMask(page, size, 'straightened');

    await page.getByRole('button', { name: 'Crop', exact: true }).click();
    const crop = page.getByTestId('crop-tool');
    await expect(crop).toBeVisible();
    for (const [label, value] of [['Width', '300'], ['Height', '400'], ['Left', '30'], ['Top', '30']] as const) {
      const field = crop.getByRole('spinbutton', { name: label, exact: true });
      await field.fill(value);
      await field.press('Enter');
    }
    await crop.getByRole('button', { name: 'Done' }).click();
    await expect(crop).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (window.__photosHarness?.recipe as { framing: { crop: unknown } }).framing.crop)).not.toBeNull();
    await openFirstMask(page);
    await expectFramedMask(page, size, 'cropped');
  });

  test('the working image and the full size show a combined mask with a range on the same parts', async ({ page }) => {
    // Larger than the working image (2048 pixels at least, by the window's size).
    const opened = await openPicture(page, { width: 3200, height: 2400, isHeld: true });
    const size = { width: 3200, height: 2400 };
    await rangeBrushGradient(page, opened);
    const working = await page.evaluate(() => window.__photonamousScreenEngine?.documentSize());
    expect(working?.width).toBeLessThan(3200);
    await expectFramedMask(page, size, 'working image');
    await page.getByRole('button', { name: 'Full', exact: true }).click();
    await expect
      .poll(() => page.evaluate(() => window.__photonamousScreenEngine?.documentSize()), { timeout: 5 * 60_000 })
      .toEqual({ width: 3200, height: 2400 });
    await expect(page.getByTestId('loading-badge')).toHaveCount(0);
    const fitted = await page.getByTestId('zoom-readout').inputValue();
    await page.getByRole('button', { name: 'Fit', exact: true }).click();
    await expect(page.getByTestId('zoom-readout')).not.toHaveValue(fitted);
    await expect.poll(() => page.evaluate(() => window.__photonamousScreenEngine?.isScreenCurrent?.() ?? false)).toBe(true);
    await expectFramedMask(page, size, 'full size');
  });

  test('the export shows what the screen shows for a combined mask', async ({ page }) => {
    const opened = await openPicture(page);
    const points = FRAMED_POINTS.map((p) => p.at);
    // The photo's own colours, read before there is a mask to darken them.
    const plain = await coloursAt(page, opened.box, points);
    await rangeBrushGradient(page, opened);
    await setMaskValue(page, 'Mask 1', 'Exposure', '-2');
    await expectNoRedAt(page, opened.box, points[0] ?? TOP_LEFT);
    await expect
      .poll(async () => (await coloursAt(page, opened.box, points)).map((c, i) => luma(c) < luma(plain[i] ?? NONE) - 12))
      .toEqual(FRAMED_POINTS.map((p) => p.isCovered));
    const shown = await coloursAt(page, opened.box, points);

    const count = await page.evaluate(() => window.__photosHarness?.exports.length ?? 0);
    await page.getByRole('button', { name: 'Export' }).click();
    await page.waitForFunction((n) => (window.__photosHarness?.exports.length ?? 0) > n, count);
    const exported = await page.evaluate(
      async ({ index, points }) => {
        const blob = window.__photosHarness?.exports[index]?.blob;
        if (!blob) throw new Error('no export');
        const bitmap = await createImageBitmap(blob);
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('no 2d context');
        ctx.drawImage(bitmap, 0, 0);
        return points.map((p) => {
          const d = ctx.getImageData(Math.round(p.x * bitmap.width) - 2, Math.round(p.y * bitmap.height) - 2, 5, 5).data;
          let r = 0;
          let g = 0;
          let b = 0;
          for (let i = 0; i < d.length; i += 4) {
            r += d[i] ?? 0;
            g += d[i + 1] ?? 0;
            b += d[i + 2] ?? 0;
          }
          return { r: r / 25, g: g / 25, b: b / 25 };
        });
      },
      { index: count, points },
    );
    exported.forEach((c, i) => expect(Math.abs(luma(c) - luma(shown[i] ?? NONE)), `point ${i}: the export against the screen`).toBeLessThan(6));
  });
});
