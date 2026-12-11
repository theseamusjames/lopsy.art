/**
 * Records the Reddit ad: a timelapse of one real edit of DSCF9246.RAF
 * (oranges and persimmons at a market stall) in the public playground on
 * photonamous.com, about ten seconds, 4:3. See reddit-ad.config.ts for how
 * to run it, and docs/photonamous-demo-reel.md, "The Reddit ad".
 *
 * Everything on screen is the production app doing the real thing, driven
 * with the pointer: the crop is dragged, the sliders are swept, the colour
 * fields are picked, the panels are opened and folded. Each step waits for
 * the page to stop drawing (the render, the histogram) before the next, so
 * the session is recorded at the app's own speed; the frames are then
 * played back evenly faster to fit `REDDIT_AD_SECONDS`, and the finished
 * edit is held for a second at the end.
 *
 * The frame is a part of the window: the Edit view's top bar from
 * "← Library" to its right end, the stage with the zoom bar, and the whole
 * right column. The app's header, the folded left column, the filmstrip and
 * the status bar are outside it. The window is sized (AD_VIEWPORT) so that
 * part is 4:3; the script measures it from the page and stops if it is not.
 */
import { chromium, expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AD_HEIGHT, AD_SCALE, AD_VIEWPORT, AD_WIDTH } from './reddit-ad.config';
import { hardwareGpuArgs } from './gpu-args';
import { drawnPointerScript, ffmpeg, glide, type Point, type ScreenFrame, type Screencast, startScreencast } from './screen-recording';

const here = dirname(fileURLToPath(import.meta.url));
const ORIGIN = process.env.REDDIT_AD_URL ?? 'https://photonamous.com';
/** The playground's id for DSCF9246.RAF (its manifest); `?photo=` opens it first. */
const PHOTO = 'dscf9246-de987786';
const FILE_NAME = 'DSCF9246.RAF';
const workDir = join(here, '../test-results/reddit-ad');
const outDir = process.env.REDDIT_AD_OUT ?? join(workDir, 'out');
const FPS = 30;
/** The edit's length in the film, then the hold on the finished edit. */
const EDIT_SECONDS = Number(process.env.REDDIT_AD_SECONDS ?? 9);
const HOLD_SECONDS = 1;

/** The tools Seamus has starred, in his order. */
const STARS = ['vibrance', 'colorGrading', 'localContrast', 'tone'];
/** Every tool of the Edit panel (edit-controls.ts PANEL_SECTIONS), so all start folded, in their groups and in Starred. */
const SECTION_IDS = ['framing', 'perspective', 'tone', 'curves', 'whiteBalance', 'vibrance', 'colorByHue', 'bwMix', 'colorCurves', 'colorGrading', 'calibration', 'localContrast', 'sharpening', 'denoise', 'lens', 'defringe', 'vignette', 'grain'];

/** The crop, normalized to the photo (5152 × 7728 as framed): the stored edit's. Its shape is the photo's, so the Original ratio holds it. */
const CROP = { x: 0.082308, y: 0.368553, width: 0.42161, height: 0.42161 };

type Group = 'Starred' | 'Light' | 'Color' | 'Detail';

/**
 * The session, in order. Values are the sliders' own (what the recipe
 * stores). `via` are the values a drag passes through before it settles,
 * so a slider is seen to overshoot and come back in one movement. The last
 * value of each control is the stored edit's.
 */
type Step =
  | { readonly kind: 'crop' }
  | { readonly kind: 'group'; readonly group: Group }
  | { readonly kind: 'open' | 'fold'; readonly tool: string }
  | { readonly kind: 'slide'; readonly tool: string; readonly label: string; readonly to: number; readonly via?: readonly number[] }
  | { readonly kind: 'tab'; readonly tool: string; readonly tab: string }
  | { readonly kind: 'pick'; readonly tool: string; readonly label: string; readonly hue: number; readonly saturation: number; readonly via?: Point }
  | { readonly kind: 'rest' };

const STEPS: readonly Step[] = [
  { kind: 'crop' },
  // White balance: warmer.
  { kind: 'group', group: 'Color' },
  { kind: 'open', tool: 'White balance' },
  { kind: 'slide', tool: 'White balance', label: 'Temperature', to: 41, via: [62] },
  { kind: 'fold', tool: 'White balance' },
  // Tone, first pass.
  { kind: 'group', group: 'Light' },
  { kind: 'open', tool: 'Tone' },
  { kind: 'slide', tool: 'Tone', label: 'Contrast', to: 12, via: [20] },
  { kind: 'slide', tool: 'Tone', label: 'Shadows', to: -35, via: [-48] },
  { kind: 'slide', tool: 'Tone', label: 'Whites', to: 30 },
  { kind: 'slide', tool: 'Tone', label: 'Blacks', to: -7, via: [-15] },
  { kind: 'fold', tool: 'Tone' },
  // Vibrance, too far.
  { kind: 'group', group: 'Color' },
  { kind: 'open', tool: 'Vibrance & saturation' },
  { kind: 'slide', tool: 'Vibrance & saturation', label: 'Vibrance', to: 45 },
  { kind: 'fold', tool: 'Vibrance & saturation' },
  // Tone, second pass.
  { kind: 'group', group: 'Light' },
  { kind: 'open', tool: 'Tone' },
  { kind: 'slide', tool: 'Tone', label: 'Shadows', to: -22 },
  { kind: 'slide', tool: 'Tone', label: 'Whites', to: 37 },
  { kind: 'slide', tool: 'Tone', label: 'Highlights', to: 2, via: [-12] },
  { kind: 'fold', tool: 'Tone' },
  // Colour grading: green-gold shadows, warm midtones, brighter highlights.
  { kind: 'group', group: 'Color' },
  { kind: 'open', tool: 'Color Grading' },
  { kind: 'pick', tool: 'Color Grading', label: 'Shadows color', hue: 117.6, saturation: 18, via: { x: 0.45, y: 0.6 } },
  { kind: 'tab', tool: 'Color Grading', tab: 'Midtones' },
  { kind: 'pick', tool: 'Color Grading', label: 'Midtones color', hue: 42.7, saturation: 32, via: { x: 0.2, y: 0.5 } },
  { kind: 'tab', tool: 'Color Grading', tab: 'Highlights' },
  { kind: 'slide', tool: 'Color Grading', label: 'Luminance', to: 29, via: [40] },
  { kind: 'fold', tool: 'Color Grading' },
  // Local contrast.
  { kind: 'group', group: 'Detail' },
  { kind: 'open', tool: 'Local contrast' },
  { kind: 'slide', tool: 'Local contrast', label: 'Large details', to: 75, via: [90] },
  { kind: 'slide', tool: 'Local contrast', label: 'Small details', to: 60 },
  { kind: 'slide', tool: 'Local contrast', label: 'Haze', to: -33, via: [-20] },
  { kind: 'fold', tool: 'Local contrast' },
  // No sharpening at the photo's default: off.
  { kind: 'open', tool: 'Sharpening' },
  { kind: 'slide', tool: 'Sharpening', label: 'Sharpen', to: 0 },
  { kind: 'slide', tool: 'Sharpening', label: 'Radius', to: 0.5 },
  { kind: 'fold', tool: 'Sharpening' },
  // Vibrance back down.
  { kind: 'group', group: 'Color' },
  { kind: 'open', tool: 'Vibrance & saturation' },
  { kind: 'slide', tool: 'Vibrance & saturation', label: 'Vibrance', to: 34 },
  { kind: 'fold', tool: 'Vibrance & saturation' },
  // The last touch, from Starred, where the film ends.
  { kind: 'group', group: 'Starred' },
  { kind: 'open', tool: 'Tone' },
  { kind: 'slide', tool: 'Tone', label: 'Shadows', to: -26 },
  { kind: 'fold', tool: 'Tone' },
  { kind: 'rest' },
];

/** What the recipe must hold at the end: the stored edit, as paths (`recipe.` dropped). */
const EXPECTED: Readonly<Record<string, unknown>> = {
  'framing.crop': CROP,
  'whiteBalance.mode': 'custom',
  'whiteBalance.temperature': 41,
  'tone.contrast': 12,
  'tone.highlights': 2,
  'tone.shadows': -26,
  'tone.whites': 37,
  'tone.blacks': -7,
  'color.vibrance': 34,
  'colorGrading.shadows.hue': 117.6,
  'colorGrading.shadows.saturation': 18,
  'colorGrading.midtones.hue': 42.7,
  'colorGrading.midtones.saturation': 32,
  'colorGrading.highlights.luminance': 29,
  'localContrast.large': 75,
  'localContrast.small': 60,
  'localContrast.haze': -33,
  'sharpness.amount': 0,
  'sharpness.radius': 0.5,
};

/** The slider thumb's width (@lopsy/ui Slider: THUMB_WIDTH): its centre travels half a thumb in from each end. */
const THUMB = 20;
/** How long the page must draw nothing before a step counts as finished: the render, the histogram, the previews. */
const QUIET_MS = 450;

function log(text: string): void {
  console.log(`${new Date().toISOString().slice(11, 19)} ${text}`);
}

/** The analytics the recording must not count as visits. */
const ANALYTICS = /\/cdn-cgi\/zaraz\/|\/cdn-cgi\/rum|google-analytics\.com|googletagmanager\.com|cloudflareinsights\.com/;

/**
 * The browser, at the GPU, with a window whose page is AD_VIEWPORT. The
 * device scale is the browser's own (`--force-device-scale-factor`), not
 * Playwright's emulation: Chromium's screencast sends an emulated page's
 * frames at its CSS size, a real scale's at its device pixels.
 */
async function openBrowser(profile: string): Promise<BrowserContext> {
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless: true,
    viewport: null,
    args: [...hardwareGpuArgs, `--window-size=${AD_VIEWPORT.width},${AD_VIEWPORT.height + 87}`, `--force-device-scale-factor=${AD_SCALE}`],
    serviceWorkers: 'block',
  });
  let blocked = 0;
  await context.route(ANALYTICS, (route) => {
    blocked += 1;
    return route.abort();
  });
  context.on('close', () => log(`analytics requests blocked: ${blocked}`));
  return context;
}

/** Sizes the window so its page is AD_VIEWPORT exactly (the window's own edges differ by platform). */
async function fitWindow(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  for (let i = 0; i < 3; i++) {
    const inner = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, scale: devicePixelRatio }));
    if (inner.scale !== AD_SCALE) throw new Error(`The page is drawn at ${inner.scale}, not ${AD_SCALE}`);
    if (inner.width === AD_VIEWPORT.width && inner.height === AD_VIEWPORT.height) break;
    const { windowId, bounds } = await cdp.send('Browser.getWindowForTarget');
    await cdp.send('Browser.setWindowBounds', {
      windowId,
      bounds: { width: (bounds.width ?? 0) + AD_VIEWPORT.width - inner.width, height: (bounds.height ?? 0) + AD_VIEWPORT.height - inner.height },
    });
    await page.waitForTimeout(300);
  }
  const inner = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  if (inner.width !== AD_VIEWPORT.width || inner.height !== AD_VIEWPORT.height) throw new Error(`The page is ${inner.width} × ${inner.height}, not the viewport asked for`);
  await cdp.detach();
}

/** What the Edit view remembers on the device, as he has it: Starred shown, his stars, every tool folded; no welcome. */
function storageScript(): string {
  const folds: Record<string, boolean> = {};
  for (const id of SECTION_IDS) {
    folds[id] = false;
    folds[`starred:${id}`] = false;
  }
  const items: Record<string, string> = {
    'photonamous.visited': '1',
    'photonamous.playground.welcomed': '1',
    'photonamous.edit-stars': JSON.stringify(STARS),
    'photonamous.edit-tools-open': JSON.stringify(folds),
    'photonamous.edit-group': 'starred',
    'photonamous.edit-column-hidden': 'false',
  };
  return `(() => { const items = ${JSON.stringify(items)}; for (const k in items) localStorage.setItem(k, items[k]); })();`;
}

/** The recipe of DSCF9246's version in the playground's database: its version row's writes, merged in order. */
async function readRecipe(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(async (fileName) => {
    const db = await new Promise<IDBDatabase>((done, fail) => {
      const req = indexedDB.open('photonamous:playground:sample');
      req.onsuccess = () => done(req.result);
      req.onerror = () => fail(req.error);
    });
    // A row is { libraryId, key, row: { key, stamps, entity } }; an entity's fields are its writes, merged in order.
    type Row = { key: string; entity?: { kind: string; id: string; writes: [unknown, Record<string, unknown>][] } };
    const rows = await new Promise<Row[]>((done, fail) => {
      const req = db.transaction('rows', 'readonly').objectStore('rows').getAll();
      req.onsuccess = () => done((req.result as { row: Row }[]).map((stored) => stored.row));
      req.onerror = () => fail(req.error);
    });
    db.close();
    const merged = (row: Row) => Object.assign({}, ...(row.entity?.writes ?? []).map(([, fields]) => fields)) as Record<string, unknown>;
    const assets = rows.filter((row) => row.entity?.kind === 'asset' && merged(row)['fileName'] === fileName);
    if (assets.length !== 1 || !assets[0]!.entity) throw new Error(`${assets.length} asset rows for ${fileName}`);
    const assetId = assets[0]!.entity.id;
    const versions = rows.filter((row) => row.entity?.kind === 'version' && merged(row)['assetId'] === assetId);
    if (versions.length !== 1) throw new Error(`${versions.length} version rows for ${fileName}`);
    return merged(versions[0]!);
  }, FILE_NAME);
}

/** The recipe's leaves, without the `recipe.` prefix. */
function recipeLeaves(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).filter(([k]) => k.startsWith('recipe.')).map(([k, v]) => [k.slice('recipe.'.length), v]));
}

/** The part of the window the film shows, in CSS pixels: the Edit view's bar, stage and right column, measured. */
async function measureFrame(page: Page): Promise<{ x: number; y: number; width: number; height: number }> {
  return page.evaluate(() => {
    const box = (selector: string) => {
      const el = document.querySelector(selector);
      if (!el) throw new Error(`Nothing matches ${selector}`);
      return el.getBoundingClientRect();
    };
    const left = box('aside[aria-label="Presets, versions and history"]').right;
    // The Edit view's top bar: the element that holds the left column's button and Back.
    const top = document.querySelector('[data-testid="bar-left"]')!.parentElement!.getBoundingClientRect().top;
    const bottom = box('nav[aria-label="Filmstrip"]').top;
    return { x: left, y: top, width: window.innerWidth - left, height: bottom - top };
  });
}

function describe(step: Step): string {
  switch (step.kind) {
    case 'crop':
      return `crop to x ${CROP.x}, y ${CROP.y}, ${CROP.width} × ${CROP.height}`;
    case 'group':
      return `rail: ${step.group}`;
    case 'open':
    case 'fold':
      return `${step.kind} ${step.tool}`;
    case 'slide':
      return `${step.tool} > ${step.label}: ${[...(step.via ?? []), step.to].join(' -> ')}`;
    case 'tab':
      return `${step.tool} > ${step.tab} tab`;
    case 'pick':
      return `${step.tool} > ${step.label}: hue ${step.hue}, saturation ${step.saturation}`;
    case 'rest':
      return 'pointer back to where it started';
  }
}

class Director {
  private at: Point;
  constructor(
    private readonly page: Page,
    private readonly cast: Screencast,
    start: Point,
  ) {
    this.at = start;
  }

  private edits(): Locator {
    return this.page.locator('aside[aria-label="Edits"]');
  }

  private tool(title: string): Locator {
    return this.edits().getByTestId('edit-panel').getByRole('region', { name: title, exact: true });
  }

  /** Waits until the page has drawn nothing new for QUIET_MS: whatever the last step started has finished. */
  async quiet(max = 15_000): Promise<void> {
    const began = Date.now();
    await this.page.waitForTimeout(120);
    while (Date.now() - this.cast.lastFrameAt() < QUIET_MS) {
      if (Date.now() - began > max) {
        log(`  still drawing after ${max} ms; going on`);
        return;
      }
      await this.page.waitForTimeout(50);
    }
  }

  /** Moves the pointer to `to` as a hand does, the time growing with the distance. */
  async moveTo(to: Point, scale = 1): Promise<void> {
    const distance = Math.hypot(to.x - this.at.x, to.y - this.at.y);
    if (distance < 0.5) return;
    await glide(this.page, this.at, to, Math.round(Math.min(380, Math.max(150, 110 + distance * 0.45)) * scale));
    this.at = to;
  }

  private async middleOf(target: Locator): Promise<Point> {
    const box = await target.boundingBox();
    if (!box) throw new Error('That element is not on screen');
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }

  async click(target: Locator): Promise<void> {
    await this.inView(target);
    await this.moveTo(await this.middleOf(target));
    await this.page.mouse.down();
    await this.page.waitForTimeout(45);
    await this.page.mouse.up();
  }

  /**
   * Scrolls the panel with the wheel, as a hand does, until `target` is wholly in it. The panel's bottom is
   * the frame's, so a target below is brought up until the panel's edge falls in the middle of the gap
   * under it: nothing after it shows cut in half, and it does not touch the edge. `alignBottom` puts it
   * there even when it is in view already.
   */
  private async inView(target: Locator, alignBottom = false): Promise<void> {
    const GAP = 5;
    let lastTop = -1;
    for (let i = 0; i < 40; i++) {
      const need = await target.evaluate(
        (el, { GAP, alignBottom }) => {
          let scroller: HTMLElement | null = el.parentElement;
          while (scroller && !(scroller.scrollHeight > scroller.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement;
          if (!scroller) return null;
          const view = scroller.getBoundingClientRect();
          const box = el.getBoundingClientRect();
          // The top of whatever is laid out after the target, for the gap under it.
          let after: Element | null = null;
          for (let at: Element | null = el; at && at !== scroller && !after; at = at.parentElement) after = at.nextElementSibling;
          const nextTop = after ? after.getBoundingClientRect().top : box.bottom + 2 * GAP;
          const gap = Math.max(2 * GAP, nextTop - box.bottom);
          const below = box.bottom + gap / 2 - view.bottom;
          const above = box.top - (view.top + GAP);
          const delta = alignBottom || below > 0 ? below : above < 0 ? above : 0;
          // Little left under it: show the rest, down to the panel's own end, rather than leave it cut.
          const rest = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop - below;
          const total = below > 0 && rest > 0 && rest < 120 ? below + rest : delta;
          return { delta: total, scrollTop: scroller.scrollTop, view: { x: view.left + view.width / 2, y: view.top + view.height / 2 } };
        },
        { GAP, alignBottom },
      );
      if (!need || Math.abs(need.delta) < 1 || need.scrollTop === lastTop) return;
      lastTop = need.scrollTop;
      const over = this.at.x > need.view.x - 140 && this.at.x < need.view.x + 140;
      if (!over) await this.moveTo({ x: need.view.x, y: this.at.y });
      await this.page.mouse.wheel(0, Math.max(-90, Math.min(90, need.delta)));
      await this.page.waitForTimeout(60);
    }
    throw new Error('Could not scroll the control into view');
  }

  async group(name: Group): Promise<void> {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const button = this.page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: new RegExp(`^${escaped}(, in use)?$`) });
    if ((await button.getAttribute('aria-pressed')) !== 'true') await this.click(button);
    await expect(button).toHaveAttribute('aria-pressed', 'true');
  }

  async setOpen(title: string, isOpen: boolean): Promise<void> {
    const heading = this.edits().getByTestId('edit-panel').getByRole('button', { name: title, exact: true });
    if ((await heading.getAttribute('aria-expanded')) !== String(isOpen)) await this.click(heading);
    await expect(heading).toHaveAttribute('aria-expanded', String(isOpen));
  }

  async tab(tool: string, name: string): Promise<void> {
    const tab = this.tool(tool).getByRole('tab', { name, exact: true });
    if ((await tab.getAttribute('aria-selected')) !== 'true') await this.click(tab);
    await expect(tab).toHaveAttribute('aria-selected', 'true');
  }

  /** Drags a slider's thumb through `via` to `to`, then, if the drag did not land on it, steps it there with the arrow keys. */
  async slide(tool: string, label: string, to: number, via: readonly number[] = []): Promise<void> {
    const input = this.tool(tool).getByRole('slider', { name: label, exact: true });
    // The slider's row: its label, track and value box.
    await this.inView(input.locator('xpath=..'));
    const box = await input.boundingBox();
    if (!box) throw new Error(`${label} is not on screen`);
    const range = await input.evaluate((el: HTMLInputElement) => ({ min: Number(el.min), max: Number(el.max), value: Number(el.value) }));
    const xOf = (v: number) => box.x + THUMB / 2 + ((v - range.min) / (range.max - range.min)) * (box.width - THUMB);
    const y = box.y + box.height / 2;
    if (range.value === to && via.length === 0) {
      log(`  ${tool} > ${label} is ${to} already`);
      return;
    }
    await this.moveTo({ x: xOf(range.value), y });
    await this.page.mouse.down();
    for (const v of [...via, to]) {
      const target = { x: xOf(v), y };
      await glide(this.page, this.at, target, Math.round(Math.min(1000, Math.max(450, Math.abs(target.x - this.at.x) * 7))));
      this.at = target;
      if (v !== to) await this.page.waitForTimeout(100);
    }
    await this.page.waitForTimeout(90);
    await this.page.mouse.up();
    let now = Number(await input.inputValue());
    for (let i = 0; i < 12 && now !== to; i++) {
      await input.press(now < to ? 'ArrowRight' : 'ArrowLeft');
      now = Number(await input.inputValue());
    }
    if (now !== to) throw new Error(`${label} ended at ${now}, not ${to}`);
    log(`  ${tool} > ${label} ${range.value} -> ${via.length ? `${via.join(' -> ')} -> ` : ''}${to}`);
  }

  /** Picks a colour on a colour field: pressed at `via` (fractions of the field), dragged to the colour. */
  async pick(tool: string, label: string, hue: number, saturation: number, via?: Point): Promise<void> {
    const field = this.tool(tool).getByRole('slider', { name: label, exact: true });
    // The field and the Hue row under it in view, the panel's edge in the gap after that row.
    await this.inView(this.tool(tool).getByRole('slider', { name: 'Hue', exact: true }).locator('xpath=..'), true);
    const box = await field.boundingBox();
    if (!box) throw new Error(`${label} is not on screen`);
    const read = async () => {
      const text = (await field.getAttribute('aria-valuetext')) ?? '';
      const match = /Hue ([\d.]+)°, saturation ([\d.]+)/.exec(text);
      return match ? { hue: Number(match[1]), saturation: Number(match[2]) } : { hue: NaN, saturation: NaN };
    };
    // Pressed where the drag starts (the colour jumps there, as a press on the field does), never at the
    // field's bottom left corner, where its Enlarge button is.
    const start = { x: box.x + (via ?? { x: 0.5, y: 0.5 }).x * box.width, y: box.y + (via ?? { x: 0.5, y: 0.5 }).y * box.height };
    await this.moveTo(start);
    await this.page.mouse.down();
    await this.page.waitForTimeout(120);
    const target = { x: box.x + (hue / 360) * box.width, y: box.y + (1 - saturation / 100) * box.height };
    await glide(this.page, this.at, target, 700);
    this.at = target;
    await this.page.waitForTimeout(90);
    await this.page.mouse.up();
    let now = await read();
    // A tenth off at most: the field moves a tenth with Alt and an arrow key.
    for (let i = 0; i < 20 && (now.hue !== hue || now.saturation !== saturation); i++) {
      const key = now.hue < hue ? 'ArrowRight' : now.hue > hue ? 'ArrowLeft' : now.saturation < saturation ? 'ArrowUp' : 'ArrowDown';
      await field.press(`Alt+${key}`);
      now = await read();
    }
    if (now.hue !== hue || now.saturation !== saturation) throw new Error(`${label} ended at ${JSON.stringify(now)}`);
    log(`  ${tool} > ${label} -> hue ${hue}, saturation ${saturation}`);
  }

  /** The crop, as a hand makes it: the corner dragged in at the photo's own shape, then the crop moved over the fruit, then Done. */
  async crop(): Promise<void> {
    const page = this.page;
    await this.click(page.getByRole('button', { name: 'Crop', exact: true }));
    const rect = page.getByTestId('crop-rect');
    await expect(rect).toBeVisible();
    await this.quiet();
    const vars = () =>
      rect.evaluate((el: HTMLElement) => {
        const px = (name: string) => parseFloat(el.style.getPropertyValue(name));
        const root = el.parentElement!.getBoundingClientRect();
        return { left: root.left + px('--crop-left'), top: root.top + px('--crop-top'), width: px('--crop-width'), height: px('--crop-height') };
      });
    // The whole photo: the crop starts there, so its box is the photo's.
    const image = await vars();
    const corner = page.getByTestId('crop-rect').locator('[data-handle="se"]');
    const cornerBox = await corner.boundingBox();
    if (!cornerBox) throw new Error('No crop corner');
    const press = { x: cornerBox.x + cornerBox.width / 2, y: cornerBox.y + cornerBox.height / 2 };
    await this.moveTo(press);
    await page.mouse.down();
    // Across, a little past, and back: the width leads, the height follows the photo's shape.
    const end = { x: press.x + (CROP.width - 1) * image.width, y: press.y + (CROP.height - 1) * image.height - 4 };
    const past = { x: press.x + (CROP.width - 1.08) * image.width, y: press.y + (CROP.height - 1.08) * image.height - 4 };
    await glide(page, press, past, 1100);
    await page.waitForTimeout(100);
    await glide(page, past, end, 500);
    this.at = end;
    await page.waitForTimeout(120);
    await page.mouse.up();
    await this.quiet();
    const shrunk = await vars();
    log(`  crop corner: width ${(shrunk.width / image.width).toFixed(6)}, height ${(shrunk.height / image.height).toFixed(6)}`);
    // Then the crop over the fruit: pressed inside it and moved by exactly the stored offset.
    const grab = { x: shrunk.left + shrunk.width * 0.5, y: shrunk.top + shrunk.height * 0.42 };
    await this.moveTo(grab);
    await page.mouse.down();
    const dropAt = { x: grab.x + CROP.x * image.width, y: grab.y + CROP.y * image.height };
    const mid = { x: grab.x + CROP.x * image.width * 0.6, y: grab.y + CROP.y * image.height * 1.12 };
    await glide(page, grab, mid, 900);
    await page.waitForTimeout(90);
    await glide(page, mid, dropAt, 500);
    this.at = dropAt;
    await page.waitForTimeout(120);
    await page.mouse.up();
    await this.quiet();
    const moved = await vars();
    log(
      `  crop: x ${((moved.left - image.left) / image.width).toFixed(6)}, y ${((moved.top - image.top) / image.height).toFixed(6)}, ` +
        `width ${(moved.width / image.width).toFixed(6)}, height ${(moved.height / image.height).toFixed(6)}`,
    );
    await this.click(page.getByRole('group', { name: 'Crop options' }).getByRole('button', { name: 'Done' }));
    await expect(rect).toHaveCount(0);
  }

  async rest(point: Point): Promise<void> {
    await this.moveTo(point, 1.2);
  }

  async run(step: Step, restAt: Point): Promise<void> {
    switch (step.kind) {
      case 'crop':
        return this.crop();
      case 'group':
        return this.group(step.group);
      case 'open':
        return this.setOpen(step.tool, true);
      case 'fold':
        return this.setOpen(step.tool, false);
      case 'slide':
        return this.slide(step.tool, step.label, step.to, step.via);
      case 'tab':
        return this.tab(step.tool, step.tab);
      case 'pick':
        return this.pick(step.tool, step.label, step.hue, step.saturation, step.via);
      case 'rest':
        return this.rest(restAt);
    }
  }
}

/**
 * The longest a frame is held, in the session's own seconds. Chromium sends
 * a frame only when the page draws something new, so a longer gap is time
 * in which nothing on screen changed (a step waiting for the page to
 * settle): it is shortened to this, which leaves out no movement and no
 * change, and the rest is sped up evenly.
 */
const LONGEST_STILL = 0.05;

/** How long each frame is held, in the session's own seconds, from the first frame to `end`. */
function holds(frames: readonly ScreenFrame[], end: number): number[] {
  return frames.map((frame, index) => Math.min((frames[index + 1]?.at ?? end) - frame.at, LONGEST_STILL));
}

/** The frames as an ffconcat list, each held for its time divided by `speed`. */
function concatList(frames: readonly ScreenFrame[], end: number, speed: number): string {
  const lines = ['ffconcat version 1.0'];
  const held = holds(frames, end);
  frames.forEach((frame, index) => {
    lines.push(`file '${frame.file}'`, `duration ${Math.max(held[index]! / speed, 0.0005).toFixed(5)}`);
  });
  lines.push(`file '${frames[frames.length - 1]!.file}'`);
  return lines.join('\n') + '\n';
}

function probe(file: string): string {
  return execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,width,height,r_frame_rate,pix_fmt:format=duration,size', '-of', 'compact', file], { encoding: 'utf8' }).trim();
}

test('record the Reddit ad', async () => {
  const phase = (name: string) => log(`== ${name}`);
  rmSync(join(workDir, 'frames'), { recursive: true, force: true });
  mkdirSync(join(workDir, 'frames'), { recursive: true });
  mkdirSync(outDir, { recursive: true });

  // A profile kept between takes (REDDIT_AD_PROFILE) keeps the original in its HTTP cache; the site's own
  // storage is cleared, so the playground opens as a new visitor's. Otherwise a new one, deleted at the end.
  const keptProfile = process.env.REDDIT_AD_PROFILE;
  const profile = keptProfile ?? join(workDir, `profile-${Date.now()}`);
  phase(`open the playground (${ORIGIN}, profile ${keptProfile ? 'kept' : 'fresh'})`);
  const context = await openBrowser(profile);
  const page = context.pages()[0] ?? (await context.newPage());
  await fitWindow(page);
  page.on('pageerror', (error) => log(`page error: ${error.message}`));
  page.on('crash', () => log('the page crashed'));
  if (keptProfile) {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Storage.clearDataForOrigin', { origin: ORIGIN, storageTypes: 'local_storage,indexeddb,file_systems,service_workers,cache_storage,cookies,websql' });
    await cdp.detach();
  }
  await context.addInitScript(drawnPointerScript());
  await context.addInitScript(storageScript());
  // Counts anything that says it is loading or working while the film is recorded: none should show.
  await context.addInitScript(() => {
    const seen = new Set<Element>();
    const w = window as unknown as { __adBusy: string[] };
    w.__adBusy = [];
    new MutationObserver(() => {
      for (const el of document.querySelectorAll('[data-testid*="loading"], [role="progressbar"], [aria-busy="true"]')) {
        if (seen.has(el)) continue;
        seen.add(el);
        w.__adBusy.push(`${new Date().toISOString().slice(11, 23)} ${el.getAttribute('data-testid') ?? el.getAttribute('role') ?? el.tagName}: ${(el.textContent ?? '').trim().slice(0, 60)}`);
      }
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-busy', 'data-testid', 'role'] });
  });

  await page.goto(`${ORIGIN}/playground?photo=${PHOTO}`);
  const view = page.getByTestId('edit-view');
  await expect(view).toHaveAttribute('data-status', 'ready', { timeout: 10 * 60_000 });
  log('Edit view ready');
  await expect(page.getByRole('heading', { name: FILE_NAME })).toBeVisible();
  // The full size replaces the working image a moment after: wait for it, and for its badge to go.
  await expect(page.getByTestId('status-bar')).toContainText('full size', { timeout: 10 * 60_000 });
  await expect(page.getByTestId('loading-badge')).toHaveCount(0, { timeout: 10 * 60_000 });
  log(`full size in; status bar: ${(await page.getByTestId('status-bar').innerText()).replace(/\s+/g, ' ')}`);
  const renderer = await page.evaluate(() => {
    const c = document.createElement('canvas').getContext('webgl2');
    const ext = c?.getExtension('WEBGL_debug_renderer_info');
    return ext && c ? String(c.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'unknown';
  });
  log(`GPU: ${renderer}`);

  // The left column folded, as he works.
  const fold = page.getByRole('button', { name: 'Hide the left column' });
  if (await fold.count()) await fold.click();
  await expect(page.getByRole('button', { name: 'Show the left column' })).toBeVisible();
  await expect(page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: /^Starred/ })).toHaveAttribute('aria-pressed', 'true');
  const opening = recipeLeaves(await readRecipe(page));
  log(`the photo opens with: ${JSON.stringify(opening)}`);

  const frame = await measureFrame(page);
  log(`frame: ${JSON.stringify(frame)} (${(frame.width / frame.height).toFixed(4)}, 4:3 is 1.3333)`);
  if (Math.abs(frame.width / frame.height - 4 / 3) > 0.004) throw new Error(`The frame is not 4:3: change AD_VIEWPORT (${JSON.stringify(frame)})`);
  await page.waitForTimeout(2500);

  // Where the pointer rests at the start and comes back to at the end, so the loop's cut changes only the photo:
  // the right column's empty space under Starred's folded tools.
  const restAt = { x: frame.x + frame.width - 190, y: frame.y + frame.height - 120 };
  await page.mouse.move(restAt.x, restAt.y);
  await page.waitForTimeout(800);

  phase('record');
  const cast = await startScreencast(page, join(workDir, 'frames'), { maxWidth: AD_VIEWPORT.width * AD_SCALE, maxHeight: AD_VIEWPORT.height * AD_SCALE });
  const director = new Director(page, cast, restAt);
  await director.quiet();
  const started = Date.now();
  const marks: { readonly step: string; readonly at: number }[] = [];
  const busyBefore = await page.evaluate(() => (window as unknown as { __adBusy: string[] }).__adBusy.length);
  for (const step of STEPS) {
    marks.push({ step: describe(step), at: Date.now() / 1000 });
    await director.run(step, restAt);
    await director.quiet();
  }
  await page.waitForTimeout(300);
  const frames = await cast.stop();
  const busy = (await page.evaluate(() => (window as unknown as { __adBusy: string[] }).__adBusy)).slice(busyBefore);
  log(busy.length ? `LOADING SHOWN while recording:\n  ${busy.join('\n  ')}` : 'nothing showed a loading state while recording');
  const tookSeconds = (Date.now() - started) / 1000;
  log(`recorded ${frames.length} frames over ${tookSeconds.toFixed(1)} s`);

  phase('read the edit back');
  await page.waitForTimeout(1500);
  const leaves = recipeLeaves(await readRecipe(page));
  const differs: string[] = [];
  for (const [path, want] of Object.entries(EXPECTED)) {
    if (JSON.stringify(leaves[path]) !== JSON.stringify(want)) differs.push(`${path}: ${JSON.stringify(leaves[path])}, wanted ${JSON.stringify(want)}`);
  }
  const extra = Object.keys(leaves).filter((path) => !(path in EXPECTED) && JSON.stringify(leaves[path]) !== JSON.stringify(opening[path]));
  log(`recipe at the end: ${JSON.stringify(leaves)}`);
  log(differs.length ? `DIFFERS:\n  ${differs.join('\n  ')}` : 'every value matches the stored edit');
  if (extra.length) log(`also changed: ${extra.map((p) => `${p}=${JSON.stringify(leaves[p])}`).join(', ')}`);
  writeFileSync(join(outDir, 'recipe-readback.json'), JSON.stringify({ opening, end: leaves, differs, extra }, null, 2) + '\n');
  await context.close();
  if (!keptProfile) rmSync(profile, { recursive: true, force: true });

  phase('encode');
  const first = frames[0]!.at;
  const end = frames[frames.length - 1]!.at + 0.05;
  const moving = holds(frames, end).reduce((sum, held) => sum + held, 0);
  const speed = moving / EDIT_SECONDS;
  log(`the session ran ${(end - first).toFixed(1)} s, ${moving.toFixed(1)} s of it with something changing: played at ${speed.toFixed(2)}x`);
  writeFileSync(join(workDir, 'frames', 'frames.json'), JSON.stringify({ frames, end, marks }));
  // Where each step falls in the film.
  const held = holds(frames, end);
  const filmTime = (at: number) => frames.reduce((sum, frame, index) => (frame.at < at ? sum + held[index]! : sum), 0) / speed;
  const timeline = marks.map((mark) => `${filmTime(mark.at).toFixed(2).padStart(5)} s  ${mark.step}`);
  log(`timeline:\n  ${timeline.join('\n  ')}`);
  writeFileSync(join(outDir, 'timeline.txt'), timeline.join('\n') + '\n');
  const list = join(workDir, 'frames', 'frames.ffconcat');
  writeFileSync(list, concatList(frames, end, speed));
  // The frames are the window at AD_SCALE; the film is the measured part of it.
  const scale = AD_SCALE;
  const crop = `crop=${Math.round(frame.width * scale)}:${Math.round(frame.height * scale)}:${Math.round(frame.x * scale)}:${Math.round(frame.y * scale)}`;
  const mp4 = join(outDir, 'oranges-edit-4x3.mp4');
  const total = EDIT_SECONDS + HOLD_SECONDS;
  ffmpeg([
    '-f', 'concat', '-safe', '0', '-i', list,
    '-vf', `${crop},scale=${AD_WIDTH}:${AD_HEIGHT}:flags=lanczos:in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p,fps=${FPS},tpad=stop_mode=clone:stop_duration=${HOLD_SECONDS + 1}`,
    '-t', String(total), '-an',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', process.env.REDDIT_AD_CRF ?? '16', '-profile:v', 'high', '-pix_fmt', 'yuv420p',
    '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-r', String(FPS), '-movflags', '+faststart',
    mp4,
  ]);
  log(`${mp4}: ${probe(mp4).replace(/\n/g, ' | ')}`);

  // Stills to look at without playing it: the first and last frames, and eight between.
  const stills = join(outDir, 'frames');
  rmSync(stills, { recursive: true, force: true });
  mkdirSync(stills, { recursive: true });
  const times = [0, ...Array.from({ length: 8 }, (_, i) => ((i + 1) * total) / 9), total - 0.04];
  times.forEach((t, i) => {
    ffmpeg(['-ss', t.toFixed(3), '-i', mp4, '-frames:v', '1', join(stills, `${String(i).padStart(2, '0')}-${t.toFixed(2)}s.png`)]);
  });
  log(`stills: ${readdirSync(stills).join(', ')}`);

  // A copy of the recorder beside the film, to record it again from there.
  for (const name of ['reddit-ad.record.ts', 'reddit-ad.config.ts', 'screen-recording.ts']) copyFileSync(join(here, name), join(outDir, name));
  if (!process.env.REDDIT_AD_KEEP_FRAMES) rmSync(join(workDir, 'frames'), { recursive: true, force: true });
  log(`done: ${(statSync(mp4).size / 1024 / 1024).toFixed(2)} MB`);
  expect(existsSync(mp4)).toBe(true);
});
