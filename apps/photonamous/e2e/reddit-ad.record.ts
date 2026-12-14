/**
 * Records a Reddit ad: a timelapse of one real edit of a photo in the
 * public playground on photonamous.com, about ten seconds, 4:3. The film
 * (its photo, its session and the recipe it ends on) is a module of its
 * own, chosen with REDDIT_AD_FILM (reddit-ad-film.ts): the oranges
 * (DSCF9246.RAF) by default, the cocktail (DSCF8078.RAF), or the statue
 * (DSCF9222.RAF, Seamus's History replayed step for step). See
 * reddit-ad.config.ts for how to run it, and docs/photonamous-demo-reel.md,
 * "The Reddit ad".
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
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AD_HEIGHT, AD_SCALE, AD_VIEWPORT, AD_WIDTH } from './reddit-ad.config';
import { chosenFilm, type Ending, type Group, type HistoryEntry, type Step } from './reddit-ad-film';
import { hardwareGpuArgs } from './gpu-args';
import { drawnPointerScript, ffmpeg, glide, type Point, type ScreenFrame, type Screencast, startScreencast } from './screen-recording';

const here = dirname(fileURLToPath(import.meta.url));
const ORIGIN = process.env.REDDIT_AD_URL ?? 'https://photonamous.com';
/** The film recorded: REDDIT_AD_FILM, the oranges by default. */
const FILM = chosenFilm();
const CROP = FILM.crop;
/** How long the curve and crop drags take, as a share of the recorder's own times (reddit-ad-film.ts `pace`). */
const CURVE_PACE = FILM.pace?.curve ?? 1;
const CROP_PACE = FILM.pace?.crop ?? 1;
const ms = (time: number, pace: number) => Math.round(time * pace);
const workDir = join(here, '../test-results/reddit-ad');
const outDir = process.env.REDDIT_AD_OUT ?? join(workDir, 'out');
const FPS = 30;
/** The edit's length in the film, then the hold on the finished edit. */
const EDIT_SECONDS = Number(process.env.REDDIT_AD_SECONDS ?? FILM.seconds);
const HOLD_SECONDS = 1;
/** How the film ends (reddit-ad-film.ts `Ending`): REDDIT_AD_ENDING, else the film's own. */
const ENDING: Ending = (() => {
  const asked = process.env.REDDIT_AD_ENDING || FILM.ending;
  if (asked !== 'hold' && asked !== 'split') throw new Error(`REDDIT_AD_ENDING must be hold or split, not ${asked}`);
  return asked;
})();
/** How far the split ending's divider goes each way, as a share of the photo: the original, then the edit, nearly whole. */
const SPLIT_WIDEST = 0.96;
/** How long the film holds the divider at each of those, in seconds, so each side can be seen. */
const SPLIT_DWELL = 0.35;
/** Added to the names of the files when the ending is not the film's own, so they sit beside its own film's. */
const SUFFIX = ENDING === FILM.ending ? '' : `-${ENDING}`;
/** Added after both: the film's own way of recording the edit, when it has more than one (`-presets`). */
const VARIANT = FILM.variant ?? '';
/**
 * Whether the split ending begins by folding the Edit column (its button at the foot of the rail), so the
 * photo takes most of the frame: REDDIT_AD_FOLD_COLUMN (1 or 0), else the film's own (`Film.foldColumn`).
 * Only with the split ending. A take that differs from the film's own is named with it (`-column-open`).
 */
const FOLD = ((): boolean => {
  const asked = process.env.REDDIT_AD_FOLD_COLUMN;
  if (asked === undefined || asked === '') return ENDING === 'split' && (FILM.foldColumn ?? false);
  if (asked !== '1' && asked !== '0') throw new Error(`REDDIT_AD_FOLD_COLUMN must be 1 or 0, not ${asked}`);
  if (asked === '1' && ENDING !== 'split') throw new Error('REDDIT_AD_FOLD_COLUMN folds the column before the split ending; the hold ending has none');
  return asked === '1';
})();
const FOLD_SUFFIX = ENDING !== 'split' || FOLD === (FILM.foldColumn ?? false) ? '' : FOLD ? '-column-folded' : '-column-open';
/** How long the film holds the larger photo once the column has folded, before Split goes on. */
const FOLD_BEAT = 0.4;
/**
 * The longest the edit may go without resting long enough for the Edit view to render its previews (1.2 s
 * unchanged). Those render on a hidden engine that lets the photo go after 20 s without a render, and loads
 * the 87 MB original again for the next, under a "Getting the original" notice whose top edge rises into
 * the frame from the filmstrip: a rest at least this often keeps the photo loaded there.
 */
const WARM_EVERY_MS = 10_000;
const WARM_REST_MS = 2_600;

/** Every tool of the Edit panel (edit-controls.ts PANEL_SECTIONS), so all start folded, in their groups and in Starred. */
const SECTION_IDS = ['framing', 'perspective', 'tone', 'curves', 'whiteBalance', 'vibrance', 'colorByHue', 'bwMix', 'colorCurves', 'colorGrading', 'calibration', 'localContrast', 'sharpening', 'denoise', 'lens', 'defringe', 'vignette', 'grain'];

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

/**
 * What the Edit view remembers on the device, as he has it: the film's own Edit column (`editColumn`), or
 * Starred shown, his stars and every tool folded; no welcome.
 */
function storageScript(): string {
  const folds: Record<string, boolean> = {};
  for (const id of SECTION_IDS) {
    folds[id] = false;
    folds[`starred:${id}`] = false;
  }
  const items: Record<string, string> = {
    'photonamous.visited': '1',
    'photonamous.playground.welcomed': '1',
    ...(FILM.editColumn ?? {
      'photonamous.edit-stars': JSON.stringify(FILM.stars),
      'photonamous.edit-tools-open': JSON.stringify(folds),
      'photonamous.edit-group': 'starred',
      'photonamous.edit-column-hidden': 'false',
    }),
  };
  return `(() => { const items = ${JSON.stringify(items)}; for (const k in items) localStorage.setItem(k, items[k]); })();`;
}

/** The recipe of the film's photo's version in the playground's database: its version row's writes, merged in order. */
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
  }, FILM.fileName);
}

/**
 * The History of the film's photo's version in the playground's database, as the Edit view lists it: its
 * history row's writes, grouped by the step that made them, in order: [label, the paths it wrote]. A write
 * that no step made (the version's opening fields) is listed as a step labelled null.
 */
async function readHistory(page: Page): Promise<[string | null, Record<string, unknown>][]> {
  return page.evaluate(async (fileName) => {
    const db = await new Promise<IDBDatabase>((done, fail) => {
      const req = indexedDB.open('photonamous:playground:sample');
      req.onsuccess = () => done(req.result);
      req.onerror = () => fail(req.error);
    });
    type Row = {
      key: string;
      entity?: { kind: string; id: string; writes: [unknown, Record<string, unknown>][] };
      history?: { versionId: string; entries: [unknown, { id: string; label: string } | null, Record<string, unknown>][] };
    };
    const rows = await new Promise<Row[]>((done, fail) => {
      const req = db.transaction('rows', 'readonly').objectStore('rows').getAll();
      req.onsuccess = () => done((req.result as { row: Row }[]).map((stored) => stored.row));
      req.onerror = () => fail(req.error);
    });
    db.close();
    const merged = (row: Row) => Object.assign({}, ...(row.entity?.writes ?? []).map(([, fields]) => fields)) as Record<string, unknown>;
    const asset = rows.find((row) => row.entity?.kind === 'asset' && merged(row)['fileName'] === fileName);
    const version = rows.find((row) => row.entity?.kind === 'version' && merged(row)['assetId'] === asset?.entity?.id);
    const history = rows.find((row) => row.key === `history/${version?.entity?.id}`)?.history;
    if (!history) throw new Error(`No history row for ${fileName}`);
    const steps: [string | null, Record<string, unknown>, string | null][] = [];
    for (const [, step, fields] of history.entries) {
      const last = steps[steps.length - 1];
      if (last && step && last[2] === step.id) Object.assign(last[1], fields);
      else steps.push([step?.label ?? null, { ...fields }, step?.id ?? null]);
    }
    return steps.map(([label, fields]) => [label, fields] as [string | null, Record<string, unknown>]);
  }, FILM.fileName);
}

/** How far two values are apart: 0 when equal; for numbers (alone, in a crop or in a curve's points) the largest difference; Infinity when their shapes differ. */
function distance(a: unknown, b: unknown): number {
  if (JSON.stringify(a) === JSON.stringify(b)) return 0;
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b);
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length ? Math.max(0, ...a.map((each, i) => distance(each, b[i]))) : Infinity;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return Math.max(0, ...[...keys].map((key) => distance((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])));
  }
  return Infinity;
}

/**
 * The recorded History's steps against the film's entries, in order: a [label, fields] entry is one step,
 * equal in both; a grouped entry (a preset set slider by slider) is its sliders' steps, each its slider's
 * label and value (and nothing the entry does not hold), together exactly the entry's fields.
 */
function compareHistory(wanted: readonly HistoryEntry[], steps: readonly [string | null, Record<string, unknown>][]) {
  const rows: Record<string, unknown>[] = [];
  const groups: Record<string, unknown>[] = [];
  let at = 0;
  wanted.forEach((want, entry) => {
    if (Array.isArray(want)) {
      const [label, fields] = want as readonly [string, Readonly<Record<string, unknown>>];
      const got = steps[at];
      const off = got ? distance(got[1], fields) : Infinity;
      rows.push({
        step: at,
        entry,
        wanted: label,
        recorded: got?.[0] ?? null,
        labelMatches: got?.[0] === label,
        valuesMatch: off === 0,
        largestDifference: off === Infinity ? 'shape differs' : off,
        ...(off === 0 ? {} : { wantedValues: fields, recordedValues: got?.[1] }),
      });
      at += 1;
      return;
    }
    const group = want as Exclude<HistoryEntry, readonly unknown[]>;
    const merged: Record<string, unknown> = {};
    group.steps.forEach((slider, i) => {
      const got = steps[at];
      const fields = got?.[1] ?? {};
      Object.assign(merged, fields);
      const others = Object.keys(fields).filter((path) => path !== slider.path);
      const valuesMatch = JSON.stringify(fields[slider.path]) === JSON.stringify(slider.value) && others.every((path) => JSON.stringify(fields[path]) === JSON.stringify(group.fields[path]));
      rows.push({
        step: at,
        entry,
        replaces: `${group.replaces} (${i + 1} of ${group.steps.length})`,
        wanted: `${slider.label} ${JSON.stringify(slider.value)}`,
        recorded: got?.[0] ?? null,
        labelMatches: typeof got?.[0] === 'string' && got[0].startsWith(`${slider.label} `),
        valuesMatch,
        recordedValues: fields,
      });
      at += 1;
    });
    const off = distance(merged, group.fields);
    groups.push({ entry, replaces: group.replaces, steps: group.steps.length, presetValues: group.fields, stepsTogether: merged, addsUp: off === 0 });
  });
  for (; at < steps.length; at++) rows.push({ step: at, entry: null, wanted: null, recorded: steps[at]![0], labelMatches: false, valuesMatch: false, recordedValues: steps[at]![1] });
  const wantedSteps = wanted.reduce((sum, want) => sum + (Array.isArray(want) ? 1 : (want as Exclude<HistoryEntry, readonly unknown[]>).steps.length), 0);
  return { rows, groups, wantedSteps };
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
  const entry = 'entry' in step && step.entry !== undefined ? `#${step.entry} ${'part' in step && step.part ? `(${step.part}) ` : ''}` : '';
  return entry + describeAction(step);
}

function describeAction(step: Step): string {
  switch (step.kind) {
    case 'crop':
      return `crop to x ${CROP.x}, y ${CROP.y}, ${CROP.width} × ${CROP.height}`;
    case 'presets':
      return step.open ? 'left column opened at Presets' : 'left column folded';
    case 'preset':
      return `Presets > ${step.name}`;
    case 'profile':
      return `Profile > ${step.name}`;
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
      return `${step.tool} > ${step.label}: ${step.via ? `pressed at hue ${Math.round(step.via.x * 3600) / 10}, saturation ${Math.round((1 - step.via.y) * 1000) / 10}, dragged to ` : ''}hue ${step.hue}, saturation ${step.saturation}${step.loose ? ' (about)' : ''}`;
    case 'curve':
      return step.onLine
        ? `${step.tool} > ${step.label}: a point added on the line near input ${step.at.x}, dragged to input ${step.to.x}, output ${step.to.y}`
        : `${step.tool} > ${step.label}: a point at input ${step.at.x}, output ${step.at.y} dragged to input ${step.to.x}, output ${step.to.y}`;
    case 'uncurve':
      return `${step.tool} > ${step.label}: the point at input ${step.at.x} taken away (double-click)`;
    case 'rest':
      return 'pointer back to where it started';
  }
}

/**
 * `glide` for a move the film plays at its own pace: placed by the clock and sent as fast as the page takes
 * them, so it lasts `ms` and the pointer has a new place for every frame of the film (glide's fixed waits
 * between moves give about 25 places a second, which a 30 fps film shows as a repeated frame every sixth).
 */
async function sweep(page: Page, from: Point, to: Point, ms: number): Promise<void> {
  const began = Date.now();
  for (let t = 0; t < 1; ) {
    t = Math.min(1, (Date.now() - began) / ms);
    const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    await page.mouse.move(from.x + (to.x - from.x) * eased, from.y + (to.y - from.y) * eased);
  }
}

class Director {
  private at: Point;
  /** The film plays from here at the session's own pace (the split ending): the pointer moves with `sweep`. */
  private atOwnPace = false;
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
    await (this.atOwnPace ? sweep : glide)(this.page, this.at, to, Math.round(Math.min(380, Math.max(150, 110 + distance * 0.45)) * scale));
    this.at = to;
  }

  private async middleOf(target: Locator): Promise<Point> {
    const box = await this.settledBox(target);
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
          // What a sticky header at the panel's top (a group's band) covers is not in view.
          let viewTop = view.top;
          for (const each of scroller.querySelectorAll('*')) {
            if (each.contains(el) || getComputedStyle(each).position !== 'sticky') continue;
            const r = each.getBoundingClientRect();
            if (r.top <= view.top + 2 && r.bottom > viewTop) viewTop = r.bottom;
          }
          // The top of whatever is laid out after the target, for the gap under it.
          let after: Element | null = null;
          for (let at: Element | null = el; at && at !== scroller && !after; at = at.parentElement) after = at.nextElementSibling;
          const nextTop = after ? after.getBoundingClientRect().top : box.bottom + 2 * GAP;
          const gap = Math.max(2 * GAP, nextTop - box.bottom);
          const below = box.bottom + gap / 2 - view.bottom;
          const above = box.top - (viewTop + GAP);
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
    if (isOpen) await this.noRowCutAtTheEnd(heading);
  }

  /**
   * A tool just opened may leave the panel's last row (Reset all) cut by the frame's bottom edge with no
   * control below it to scroll to: when a little is left under the panel's edge, it is scrolled into view.
   */
  private async noRowCutAtTheEnd(inside: Locator): Promise<void> {
    await this.page.waitForTimeout(200);
    const need = await inside.evaluate((el) => {
      let scroller: HTMLElement | null = el.parentElement;
      while (scroller && !(scroller.scrollHeight > scroller.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement;
      if (!scroller) return null;
      const view = scroller.getBoundingClientRect();
      return { rest: scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop, view: { x: view.left + view.width / 2, y: view.top + view.height / 2 } };
    });
    if (!need || need.rest <= 0 || need.rest >= 120) return;
    const over = this.at.x > need.view.x - 140 && this.at.x < need.view.x + 140;
    if (!over) await this.moveTo({ x: need.view.x, y: this.at.y });
    await this.page.mouse.wheel(0, need.rest + 2);
    await this.page.waitForTimeout(60);
  }

  async tab(tool: string, name: string): Promise<void> {
    const tab = this.tool(tool).getByRole('tab', { name, exact: true });
    if ((await tab.getAttribute('aria-selected')) !== 'true') await this.click(tab);
    await expect(tab).toHaveAttribute('aria-selected', 'true');
  }

  /**
   * Drags a slider's thumb through `via` to `to`, as one History step. Where the drag lands a step off, the
   * pointer, still held, is moved a fraction at a time until the slider reads `to`; where the pointer cannot
   * reach `to` (the track's pixels skip a value), the arrow key is held while the pointer is (its one key-up
   * is the change's one commit). A press that misses the thumb (the panel still moving) changes nothing and
   * is tried again.
   */
  async slide(tool: string, label: string, to: number, via: readonly number[] = []): Promise<void> {
    const input = this.tool(tool).getByRole('slider', { name: label, exact: true });
    for (let attempt = 0; ; attempt++) {
      // The slider's row: its label, track and value box.
      await this.inView(input.locator('xpath=..'));
      const box = await this.settledBox(input);
      const range = await input.evaluate((el: HTMLInputElement) => ({ min: Number(el.min), max: Number(el.max), step: Number(el.step) || 1, value: Number(el.value) }));
      const perValue = (box.width - THUMB) / (range.max - range.min);
      const xOf = (v: number) => box.x + THUMB / 2 + (v - range.min) * perValue;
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
      let now = Number(await input.inputValue());
      if (now === range.value) {
        await this.page.mouse.up();
        if (attempt === 0) {
          log(`  ${label}: the press missed the thumb; again`);
          continue;
        }
        throw new Error(`${label} did not move`);
      }
      // A fraction of a value's width at a time, either side of where the difference says.
      const base = this.at.x + (to - now) * perValue;
      for (const k of [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75, 1, -1]) {
        if (now === to) break;
        const target = { x: base + k * perValue * range.step, y };
        await this.page.mouse.move(target.x, target.y);
        this.at = target;
        await this.page.waitForTimeout(30);
        now = Number(await input.inputValue());
      }
      if (now !== to) {
        const key = now < to ? 'ArrowRight' : 'ArrowLeft';
        const presses = Math.round(Math.abs(to - now) / range.step);
        log(`  ${label}: the pointer reaches ${now}, not ${to}: ${key} held for ${presses} while the pointer is`);
        if (!(await input.evaluate((el) => el === document.activeElement))) throw new Error(`${label} does not have focus`);
        for (let i = 0; i < presses; i++) await this.page.keyboard.down(key);
        await this.page.keyboard.up(key);
        now = Number(await input.inputValue());
      }
      await this.page.waitForTimeout(90);
      await this.page.mouse.up();
      now = Number(await input.inputValue());
      if (now !== to) throw new Error(`${label} ended at ${now}, not ${to}`);
      log(`  ${tool} > ${label} ${range.value} -> ${via.length ? `${via.join(' -> ')} -> ` : ''}${to}`);
      return;
    }
  }

  /** The element's box once it has stopped moving (a wheel's scroll may still be easing). */
  private async settledBox(target: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
    let last = '';
    for (let i = 0; i < 40; i++) {
      const box = await target.boundingBox();
      if (!box) throw new Error('That element is not on screen');
      const now = JSON.stringify(box);
      if (now === last) return box;
      last = now;
      await this.page.waitForTimeout(40);
    }
    throw new Error('That element does not stop moving');
  }

  /**
   * Picks a colour on a colour field: pressed at `via` (fractions of the field), dragged to the colour. A
   * colour at the field's edge (no saturation, hue 0 or 360) is dragged a little past it, where the field
   * holds the edge. `loose`: where the drag lands is kept, not finished with the keyboard.
   */
  async pick(tool: string, label: string, hue: number, saturation: number, via?: Point, loose = false): Promise<void> {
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
    const PAST = 6;
    const target = {
      x: box.x + (hue / 360) * box.width + (hue <= 0 ? -PAST : hue >= 360 ? PAST : 0),
      y: box.y + (1 - saturation / 100) * box.height + (saturation <= 0 ? PAST : saturation >= 100 ? -PAST : 0),
    };
    await glide(this.page, this.at, target, 700);
    this.at = target;
    await this.page.waitForTimeout(90);
    await this.page.mouse.up();
    let now = await read();
    if (loose) {
      log(`  ${tool} > ${label} -> hue ${now.hue}, saturation ${now.saturation} (where the drag landed)`);
      return;
    }
    // Rarely more than a step off: the field moves a whole step with an arrow key, a tenth with Alt and one.
    for (let i = 0; i < 40 && (now.hue !== hue || now.saturation !== saturation); i++) {
      const off = now.hue !== hue ? hue - now.hue : saturation - now.saturation;
      const key = now.hue < hue ? 'ArrowRight' : now.hue > hue ? 'ArrowLeft' : now.saturation < saturation ? 'ArrowUp' : 'ArrowDown';
      await field.press(Math.abs(off) >= 1 ? key : `Alt+${key}`);
      now = await read();
    }
    if (now.hue !== hue || now.saturation !== saturation) throw new Error(`${label} ended at ${JSON.stringify(now)}`);
    log(`  ${tool} > ${label} -> hue ${hue}, saturation ${saturation}`);
  }

  /** The crop, as a hand makes it: the corner dragged in at the photo's own shape, then the crop moved over the subject, then Done. */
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
    await glide(page, press, past, ms(1100, CROP_PACE));
    await page.waitForTimeout(ms(100, CROP_PACE));
    await glide(page, past, end, ms(500, CROP_PACE));
    this.at = end;
    await page.waitForTimeout(ms(120, CROP_PACE));
    await page.mouse.up();
    await this.quiet();
    const shrunk = await vars();
    log(`  crop corner: width ${(shrunk.width / image.width).toFixed(6)}, height ${(shrunk.height / image.height).toFixed(6)}`);
    // Then the crop over the subject: pressed inside it and moved by exactly the stored offset (none when
    // the crop keeps the photo's top left).
    if (CROP.x === 0 && CROP.y === 0) {
      await this.click(page.getByRole('group', { name: 'Crop options' }).getByRole('button', { name: 'Done' }));
      await expect(rect).toHaveCount(0);
      return;
    }
    const grab = { x: shrunk.left + shrunk.width * 0.5, y: shrunk.top + shrunk.height * 0.42 };
    await this.moveTo(grab);
    await page.mouse.down();
    const dropAt = { x: grab.x + CROP.x * image.width, y: grab.y + CROP.y * image.height };
    const mid = { x: grab.x + CROP.x * image.width * 0.6, y: grab.y + CROP.y * image.height * 1.12 };
    await glide(page, grab, mid, ms(900, CROP_PACE));
    await page.waitForTimeout(ms(90, CROP_PACE));
    await glide(page, mid, dropAt, ms(500, CROP_PACE));
    this.at = dropAt;
    await page.waitForTimeout(ms(120, CROP_PACE));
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

  /** A curve's editor, its drawing and where a point of its unit box is on screen. */
  private async curveBox(tool: string, label: string): Promise<{ readonly editor: Locator; readonly at: (p: Point) => Point }> {
    const editor = this.tool(tool).getByRole('group', { name: label, exact: true });
    // The drawing and the Add point row under it.
    await this.inView(editor.locator('xpath=..'));
    const box = await this.settledBox(editor);
    return { editor, at: (p) => ({ x: box.x + p.x * box.width, y: box.y + (1 - p.y) * box.height }) };
  }

  /** The points of a curve, as its sliders read them (levels, 0 to 255). */
  private async curveLevels(editor: Locator): Promise<string> {
    return (await editor.getByRole('slider').evaluateAll((points) => points.map((p) => p.getAttribute('aria-valuetext') ?? ''))).join('; ');
  }

  /**
   * Presses on a curve at `at` (a point there is grabbed, elsewhere a point is added) and drags to `to`,
   * slowly at the end, as a hand settles it; the release is exactly on `to`. With `onLine`, the press is on
   * the curve's line at `at.x`, or, where that is within reach of a point (which a press there would grab),
   * half way between the two points either side.
   */
  async curve(tool: string, label: string, at: Point, to: Point, onLine = false): Promise<void> {
    const { editor, at: screen } = await this.curveBox(tool, label);
    const press = screen(onLine ? await this.onTheLine(editor, at.x) : at);
    await this.moveTo(press);
    await this.page.mouse.down();
    await this.page.waitForTimeout(ms(80, CURVE_PACE));
    const end = screen(to);
    const past = { x: end.x, y: end.y - (end.y - press.y) * 0.15 };
    await glide(this.page, press, past, ms(650, CURVE_PACE));
    await this.page.waitForTimeout(ms(90, CURVE_PACE));
    await glide(this.page, past, end, ms(350, CURVE_PACE));
    this.at = end;
    await this.page.waitForTimeout(ms(120, CURVE_PACE));
    await this.page.mouse.up();
    log(`  ${tool} > ${label}: ${await this.curveLevels(editor)}`);
  }

  /** Where a press adds a point on the curve's drawn line near input `x`, in its unit box, clear of its points. */
  private async onTheLine(editor: Locator, x: number): Promise<Point> {
    const drawn = await editor.evaluate((svg: SVGSVGElement) => {
      const box = svg.viewBox.baseVal;
      const d = svg.querySelector('path')?.getAttribute('d') ?? '';
      const line = [...d.matchAll(/[ML](-?[\d.]+),(-?[\d.]+)/g)].map((m) => ({ x: Number(m[1]) / box.width, y: 1 - Number(m[2]) / box.height }));
      const points = [...svg.querySelectorAll('[role="slider"]')].map((c) => ({ x: Number(c.getAttribute('cx')) / box.width, y: 1 - Number(c.getAttribute('cy')) / box.height }));
      return { line, points };
    });
    const yAt = (px: number) => {
      const i = Math.max(1, drawn.line.findIndex((p) => p.x >= px));
      const a = drawn.line[i - 1]!;
      const b = drawn.line[i]!;
      return b.x === a.x ? a.y : a.y + ((b.y - a.y) * (px - a.x)) / (b.x - a.x);
    };
    // A press within 0.04 of a point grabs it (curve-editor-math HIT_RADIUS): keep clear of that, with room.
    const clear = (p: Point) => drawn.points.every((q) => Math.hypot(p.x - q.x, p.y - q.y) > 0.05 && Math.abs(p.x - q.x) > 0.02);
    const right = drawn.points.find((q) => q.x > x);
    const left = [...drawn.points].reverse().find((q) => q.x < x);
    const tries = [x, left && right ? (left.x + right.x) / 2 : x];
    for (const tryX of tries) {
      const p = { x: tryX, y: yAt(tryX) };
      if (clear(p)) return p;
    }
    throw new Error(`No place on the line near ${x} clear of the points`);
  }

  /** Takes a curve's point away: a double-click on it. */
  async uncurve(tool: string, label: string, at: Point): Promise<void> {
    const { editor, at: screen } = await this.curveBox(tool, label);
    // Where the point is now (the drag that made it may have settled a hair off `at`): the inner point nearest it.
    const points = await editor.getByRole('slider').evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { name: el.getAttribute('aria-label') ?? '', x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }),
    );
    const want = screen(at);
    const inner = points.filter((p) => p.name !== 'Black point' && p.name !== 'White point');
    const target = inner.sort((a, b) => Math.hypot(a.x - want.x, a.y - want.y) - Math.hypot(b.x - want.x, b.y - want.y))[0];
    if (!target) throw new Error(`${label} has no point to take away`);
    await this.moveTo(target);
    await this.page.waitForTimeout(80);
    await this.page.mouse.dblclick(target.x, target.y, { delay: 40 });
    await expect(editor.getByRole('slider')).toHaveCount(points.length - 1);
    log(`  ${tool} > ${label}: ${await this.curveLevels(editor)}`);
  }

  private leftColumn(): Locator {
    return this.page.locator('aside[aria-label="Presets, versions and history"]');
  }

  /** Opens the left column at Presets with its icon in the folded strip, or folds it with the bar's button. */
  async presets(open: boolean): Promise<void> {
    if (open) {
      await this.click(this.page.getByRole('button', { name: 'Show Presets', exact: true }));
      await expect(this.leftColumn().getByRole('list', { name: 'Presets' })).toBeVisible();
    } else {
      // Up the stage to the bar first: straight across, the pointer would pass over the presets, which preview.
      const hide = this.page.getByRole('button', { name: 'Hide the left column', exact: true });
      await this.moveTo({ x: this.at.x, y: (await this.middleOf(hide)).y });
      await this.click(hide);
      await expect(this.page.getByRole('button', { name: 'Show the left column', exact: true })).toBeVisible();
    }
  }

  /**
   * Clicks a preset in the open left column. A preset under the pointer previews on the photo, so the
   * pointer comes to it along its own row, from outside the list (the stage on its right, or the column's
   * margin on its left when it is already in the column), and leaves the same way.
   */
  async preset(name: string): Promise<void> {
    const list = this.leftColumn().getByRole('list', { name: 'Presets' });
    const button = list.getByRole('button', { name, exact: true });
    const row = await this.middleOf(button);
    const column = (await this.leftColumn().boundingBox())!;
    const buttonBox = (await button.boundingBox())!;
    const isInColumn = this.at.x < column.x + column.width;
    const beside = isInColumn ? { x: Math.max(2, buttonBox.x - 6), y: row.y } : { x: column.x + column.width + 30, y: row.y };
    if (isInColumn) await this.moveTo({ x: beside.x, y: this.at.y });
    await this.moveTo(beside);
    await this.moveTo(row);
    await this.page.mouse.down();
    await this.page.waitForTimeout(45);
    await this.page.mouse.up();
    await this.quiet();
    await this.moveTo({ x: column.x + column.width + 30, y: row.y });
  }

  /**
   * Chooses a profile in the Color group's Profile menu. Its list is the browser's own, which the
   * screencast does not draw: the pointer goes onto the menu, it is chosen there, and the film shows the
   * menu's new name.
   */
  async profile(name: string): Promise<void> {
    const menu = this.edits().getByRole('combobox', { name: 'Profile', exact: true });
    await this.inView(menu.locator('xpath=ancestor::section[1]'));
    await this.moveTo(await this.middleOf(menu));
    await this.page.waitForTimeout(150);
    await menu.selectOption({ label: name });
    await expect(menu.locator('option:checked')).toHaveText(name);
    log(`  Profile -> ${name}`);
  }

  async rest(point: Point): Promise<void> {
    await this.moveTo(point, 1.2);
  }

  private splitButton(): Locator {
    return this.page.getByTestId('edit-view').getByRole('button', { name: 'Split', exact: true });
  }

  /** The pointer onto the zoom bar's Split button, where the split ending begins. */
  async toSplitButton(): Promise<void> {
    await this.moveTo(await this.middleOf(this.splitButton()), 1.2);
  }

  /** The photo's place on the stage, for the log: the canvas's box. */
  async photoBox(): Promise<string> {
    const box = await this.page.getByTestId('edit-view').locator('canvas').first().boundingBox();
    return box ? `${box.x.toFixed(1)},${box.y.toFixed(1)} ${box.width.toFixed(1)} × ${box.height.toFixed(1)}` : 'none';
  }

  /**
   * The start of the split ending with `FOLD`, at the session's own pace: the Edit column folded with its own
   * button at the foot of the rail, the stage widening and the photo growing, held `FOLD_BEAT` on the larger
   * photo, then the pointer onto the Split button.
   */
  async foldColumn(mark: (what: string) => void, hold: (seconds: number) => void): Promise<void> {
    this.atOwnPace = true;
    const before = await this.photoBox();
    await this.click(this.page.getByRole('button', { name: 'Hide the right column', exact: true }));
    await expect(this.page.getByRole('button', { name: 'Show the right column', exact: true })).toBeVisible();
    await this.quiet();
    log(`  the photo on the stage: ${before} with the column, ${await this.photoBox()} folded`);
    mark('right column folded');
    hold(FOLD_BEAT);
    mark('pointer to the Split button');
    await this.toSplitButton();
  }

  /**
   * The split ending (`Ending`), from the pointer on the Split button. `mark` names a moment for the
   * timeline and the stills; `hold` asks for the picture on show now to be held that many seconds of film.
   * The photo must not move or change size as the split opens and closes: its place is logged, and a
   * change is reported, not hidden.
   */
  async splitEnding(restAt: Point, mark: (what: string) => void, hold: (seconds: number) => void): Promise<void> {
    const page = this.page;
    const divider = page.getByTestId('split-divider');
    const photoBox = () => this.photoBox();
    const closedBox = await photoBox();
    this.atOwnPace = true;
    mark('Split on');
    await this.click(this.splitButton());
    await expect(divider).toBeVisible();
    const startsAt = Number(await divider.getAttribute('aria-valuenow'));
    if (startsAt !== 0) log(`  THE DIVIDER OPENED AT ${startsAt} %, not at the photo's left edge`);
    // The before picture, rendered for the split, in and decoded before the divider uncovers any of it.
    const before = page.getByTestId('split-before');
    await expect(before).toHaveCount(1, { timeout: 60_000 });
    await before.evaluate((img: HTMLImageElement) => img.decode());
    // Which render the before side shows, and at what size against the size it is drawn at: one rendered
    // again during the ending would swap in under the divider (a soft picture, then a sharp one).
    const beforeImage = () =>
      before.evaluate((img: HTMLImageElement) => ({ src: img.src, natural: img.naturalWidth, shown: Math.round(img.getBoundingClientRect().width * devicePixelRatio) }));
    const beforeAtStart = await beforeImage();
    log(`  the before side: ${beforeAtStart.natural} px wide, drawn at ${beforeAtStart.shown} device px`);
    await this.quiet();
    const openBox = await photoBox();
    log(`  the photo on the stage: ${closedBox} closed, ${openBox} with the split open${openBox === closedBox ? '' : ' (IT MOVED)'}`);
    const track = await divider.evaluate((el: HTMLElement) => {
      const stage = el.parentElement!.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      const px = (name: string) => parseFloat(el.style.getPropertyValue(name)) || 0;
      return { left: stage.left + px('--split-left'), width: px('--split-width'), knob: { x: box.left + box.width / 2, y: box.top + box.height / 2 } };
    });
    const at = (fraction: number): Point => ({ x: track.left + track.width * fraction, y: track.knob.y });
    // Onto the divider, then across until nearly all of the photo is the original, back until nearly all of it
    // is the edit (each held a moment, so it can be seen), and to rest at half.
    await this.moveTo(track.knob);
    await page.waitForTimeout(120);
    await page.mouse.down();
    await page.waitForTimeout(80);
    let from = track.knob;
    const moves = [
      [SPLIT_WIDEST, 860, 'divider at its widest right: the original', SPLIT_DWELL],
      [1 - SPLIT_WIDEST, 980, 'divider at its widest left: the edit', SPLIT_DWELL],
      [0.5, 680, 'divider at 50 %', 0],
    ] as const;
    for (const [fraction, ms, name, dwell] of moves) {
      await sweep(page, from, at(fraction), ms);
      from = at(fraction);
      this.at = from;
      mark(name);
      if (dwell > 0) hold(dwell);
      await page.waitForTimeout(110);
    }
    await page.mouse.up();
    const rests = Number(await divider.getAttribute('aria-valuenow'));
    if (rests !== 50) throw new Error(`The divider rests at ${rests} %, not 50 %`);
    await this.quiet();
    mark('hold at 50 %');
    hold(HOLD_SECONDS);
    const beforeAtEnd = await beforeImage();
    log(beforeAtEnd.src === beforeAtStart.src ? '  the before side was not rendered again during the ending' : `  THE BEFORE SIDE WAS RENDERED AGAIN during the ending (${beforeAtEnd.natural} px wide)`);
    await this.click(this.splitButton());
    await expect(divider).toHaveCount(0);
    await this.quiet();
    const closedAgain = await photoBox();
    log(`  the photo on the stage after the split: ${closedAgain}${closedAgain === closedBox ? '' : ' (IT MOVED)'}`);
    mark('Split off');
    await this.moveTo(restAt, 1.2);
    await this.quiet();
    mark('final hold');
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
        return this.pick(step.tool, step.label, step.hue, step.saturation, step.via, step.loose);
      case 'curve':
        return this.curve(step.tool, step.label, step.at, step.to, step.onLine);
      case 'presets':
        return this.presets(step.open);
      case 'preset':
        return this.preset(step.name);
      case 'profile':
        return this.profile(step.name);
      case 'uncurve':
        return this.uncurve(step.tool, step.label, step.at);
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

/**
 * How long each frame is held, in the session's own seconds, from the first frame to `end`. A frame the
 * same, byte for byte, as the one before it (Chromium sends some when the page redraws without changing,
 * as it does for a few seconds after the crop) changes nothing on screen: it is held for no time, so the
 * still it belongs to is shortened as any other.
 */
function holds(frames: readonly ScreenFrame[], end: number, dir: string): number[] {
  let before: Buffer | null = null;
  return frames.map((frame, index) => {
    const bytes = readFileSync(join(dir, frame.file));
    const isRepeat = before !== null && before.equals(bytes);
    before = bytes;
    return isRepeat ? 0 : Math.min((frames[index + 1]?.at ?? end) - frame.at, LONGEST_STILL);
  });
}

/**
 * The frames as an ffconcat list, each held for its duration in the film. Each JPEG is read at a frame rate
 * of 90000 (`option framerate`): at the image reader's default, 25, every time in the list is rounded to a
 * 25th of a second, and a 30 fps film made from it repeats every sixth frame.
 */
function concatList(frames: readonly ScreenFrame[], durations: readonly number[]): string {
  const lines = ['ffconcat version 1.0'];
  frames.forEach((frame, index) => {
    lines.push(`file '${frame.file}'`, 'option framerate 90000', `duration ${Math.max(durations[index]!, 0.0005).toFixed(5)}`);
  });
  lines.push(`file '${frames[frames.length - 1]!.file}'`, 'option framerate 90000');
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
      for (const el of document.querySelectorAll('[data-testid*="loading"], [role="progressbar"], [aria-busy="true"], [role="status"]')) {
        if (seen.has(el)) continue;
        // A status says it is working only when it says the original is coming (the Edit view's download notice).
        if (el.getAttribute('role') === 'status' && !/the original/.test(el.textContent ?? '')) continue;
        seen.add(el);
        w.__adBusy.push(`${new Date().toISOString().slice(11, 23)} ${el.getAttribute('data-testid') ?? el.getAttribute('role') ?? el.tagName}: ${(el.textContent ?? '').trim().slice(0, 60)}`);
      }
    }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-busy', 'data-testid', 'role'] });
  });

  await page.goto(`${ORIGIN}/playground?photo=${FILM.photo}`);
  const view = page.getByTestId('edit-view');
  await expect(view).toHaveAttribute('data-status', 'ready', { timeout: 10 * 60_000 });
  log('Edit view ready');
  await expect(page.getByRole('heading', { name: FILM.fileName })).toBeVisible();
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
  // The rail shows the group the Edit column remembers: Starred, or the film's own.
  const openingGroup = (FILM.editColumn?.['photonamous.edit-group'] ?? 'starred').replace(/^./, (c) => c.toUpperCase());
  await expect(page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: new RegExp(`^${openingGroup}`) })).toHaveAttribute('aria-pressed', 'true');
  const opening = recipeLeaves(await readRecipe(page));
  log(`the photo opens with: ${JSON.stringify(opening)}`);

  const frame = await measureFrame(page);
  log(`frame: ${JSON.stringify(frame)} (${(frame.width / frame.height).toFixed(4)}, 4:3 is 1.3333)`);
  if (Math.abs(frame.width / frame.height - 4 / 3) > 0.004) throw new Error(`The frame is not 4:3: change AD_VIEWPORT (${JSON.stringify(frame)})`);
  await page.waitForTimeout(2500);

  if (ENDING === 'split') {
    // The split's divider waits at the photo's left edge, where all of the photo right of it is the edit, so
    // opening the split at the end changes nothing in the picture: set off camera, as the trailer does. The
    // divider's place is the Edit view's for as long as the photo is open.
    const split = view.getByRole('button', { name: 'Split', exact: true });
    await split.click();
    const divider = page.getByTestId('split-divider');
    await expect(divider).toBeVisible();
    const knob = (await divider.boundingBox())!;
    const y = knob.y + knob.height / 2;
    await page.mouse.move(knob.x + knob.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(knob.x - 30, y);
    await page.mouse.move(frame.x - 20, y);
    await page.mouse.up();
    await expect(divider).toHaveAttribute('aria-valuenow', '0');
    // The before side rendered: the hidden engine the Edit view renders it (and its previews) on has loaded the
    // original now, off camera, rather than with the first preview, under its download notice.
    await expect(page.getByTestId('split-before')).toHaveCount(1, { timeout: 120_000 });
    await expect(page.getByText(/the original/)).toHaveCount(0, { timeout: 120_000 });
    log('the split\'s before is rendered: the original is loaded for the previews');
    await split.click();
    await expect(divider).toHaveCount(0);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.waitForTimeout(1500);
  }

  // Where the pointer rests at the start and comes back to at the end, so the loop's cut changes only the photo:
  // the right column's empty space under Starred's folded tools, or the film's own place.
  const rest = FILM.rest ?? { fromRight: 190, fromBottom: 120 };
  const restAt = { x: frame.x + frame.width - rest.fromRight, y: frame.y + frame.height - rest.fromBottom };
  await page.mouse.move(restAt.x, restAt.y);
  await page.waitForTimeout(800);

  phase('record');
  const cast = await startScreencast(page, join(workDir, 'frames'), { maxWidth: AD_VIEWPORT.width * AD_SCALE, maxHeight: AD_VIEWPORT.height * AD_SCALE });
  const director = new Director(page, cast, restAt);
  await director.quiet();
  const started = Date.now();
  const marks: { readonly step: string; readonly at: number }[] = [];
  const busyBefore = await page.evaluate(() => (window as unknown as { __adBusy: string[] }).__adBusy.length);
  // When the hidden engine last had the photo: the setup's split, then each rest (WARM_EVERY_MS).
  let warmAt = Date.now();
  let rests = 0;
  for (const step of FILM.steps) {
    if (step.kind === 'rest' && ENDING === 'split' && FOLD) {
      // The ending, at its own pace, begins with the fold: the edit ends here.
      marks.push({ step: 'end of the edit', at: Date.now() / 1000 });
    } else if (step.kind === 'rest' && ENDING === 'split') {
      marks.push({ step: 'pointer to the Split button', at: Date.now() / 1000 });
      await director.toSplitButton();
    } else {
      marks.push({ step: describe(step), at: Date.now() / 1000 });
      await director.run(step, restAt);
    }
    await director.quiet();
    if (Date.now() - warmAt > WARM_EVERY_MS) {
      // Nothing on screen changes while the previews render, so the film shows none of this wait.
      await page.waitForTimeout(WARM_REST_MS);
      warmAt = Date.now();
      rests += 1;
    }
  }
  log(`rested ${rests} times for the previews`);
  /** From here the film plays at the session's own pace (the split ending): when, and the holds asked for. */
  let rampAt: number | null = null;
  const extraHolds: { readonly at: number; readonly seconds: number }[] = [];
  if (ENDING === 'split') {
    phase('the ending: before and after');
    rampAt = Date.now() / 1000;
    const mark = (what: string) => marks.push({ step: what, at: Date.now() / 1000 });
    const hold = (seconds: number) => extraHolds.push({ at: Date.now() / 1000, seconds });
    if (FOLD) await director.foldColumn(mark, hold);
    await director.splitEnding(restAt, mark, hold);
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
  for (const [path, want] of Object.entries(FILM.expected)) {
    if (JSON.stringify(leaves[path]) !== JSON.stringify(want)) differs.push(`${path}: ${JSON.stringify(leaves[path])}, wanted ${JSON.stringify(want)}`);
  }
  const extra = Object.keys(leaves).filter((path) => !(path in FILM.expected) && JSON.stringify(leaves[path]) !== JSON.stringify(opening[path]));
  log(`recipe at the end: ${JSON.stringify(leaves)}`);
  log(differs.length ? `DIFFERS:\n  ${differs.join('\n  ')}` : 'every value matches the stored edit');
  if (extra.length) log(`also changed: ${extra.map((p) => `${p}=${JSON.stringify(leaves[p])}`).join(', ')}`);
  // The History, step for step, against the one the film replays: by label and by the values each wrote.
  let historyCheck: Record<string, unknown> | undefined;
  if (FILM.history) {
    const recorded = await readHistory(page);
    const unlabelled = recorded.filter(([label]) => label === null);
    const steps = recorded.filter(([label]) => label !== null);
    const { rows, groups, wantedSteps } = compareHistory(FILM.history, steps);
    const bad = rows.filter((row) => !row['labelMatches'] || !row['valuesMatch']);
    const short = groups.filter((group) => !group['addsUp']);
    log(
      `History: ${steps.length} steps recorded, ${wantedSteps} wanted; ${bad.length ? `${bad.length} DIFFER: ${bad.map((row) => `step ${row['step']} ${row['recorded']} (wanted ${row['wanted']})`).join('; ')}` : 'every step matches by label and values'}` +
        (groups.length ? `; ${groups.length} entries made by several steps, ${short.length ? `${short.length} DO NOT ADD UP` : 'each adds up to its entry'}` : ''),
    );
    if (unlabelled.length) log(`  writes no step made: ${JSON.stringify(unlabelled.map(([, fields]) => fields))}`);
    historyCheck = { recordedSteps: steps.length, wantedSteps, stepsThatDiffer: bad.length, writesWithoutAStep: unlabelled.map(([, fields]) => fields), ...(groups.length ? { entriesMadeBySeveralSteps: groups } : {}), steps: rows };
  }
  // How far each value is from the one wanted (0 for most; the crop and the curves are pointer drags).
  const offBy = Object.fromEntries(Object.entries(FILM.expected).map(([path, want]) => [path, distance(leaves[path], want)]).filter(([, off]) => off !== 0));
  writeFileSync(join(outDir, `recipe-readback${SUFFIX}${VARIANT}${FOLD_SUFFIX}.json`), JSON.stringify({ opening, end: leaves, differs, extra, ...(Object.keys(offBy).length ? { offBy } : {}), ...(historyCheck ? { history: historyCheck } : {}) }, null, 2) + '\n');
  await context.close();
  if (!keptProfile) rmSync(profile, { recursive: true, force: true });

  phase('encode');
  const first = frames[0]!.at;
  const end = frames[frames.length - 1]!.at + 0.05;
  const held = holds(frames, end, join(workDir, 'frames'));
  // The edit is sped up evenly to EDIT_SECONDS; the split ending, from `rampAt`, plays at the session's pace.
  const isEdit = (index: number) => rampAt === null || frames[index]!.at < rampAt;
  const moving = held.reduce((sum, each, index) => (isEdit(index) ? sum + each : sum), 0);
  const speed = moving / EDIT_SECONDS;
  log(`the session ran ${(end - first).toFixed(1)} s, ${moving.toFixed(1)} s of the edit with something changing: played at ${speed.toFixed(2)}x`);
  // The split ending's last picture is held for a second, as the picture on show at a hold mark is.
  if (ENDING === 'split') extraHolds.push({ at: marks.find((mark) => mark.step === 'final hold')!.at, seconds: HOLD_SECONDS });
  const shown = frames.map((_, index) => (isEdit(index) ? held[index]! / speed : held[index]!));
  // The first picture, the pointer at rest where the film ends, is the film's first frame: shown long enough
  // that the frame rate's sampling does not skip it for one with the pointer already on its way (a jump at the loop).
  shown[0] = Math.max(shown[0]!, 2 / FPS);
  const durations = frames.map((frame, index) => {
    const next = frames[index + 1]?.at ?? Infinity;
    return shown[index]! + extraHolds.filter((h) => h.at >= frame.at && h.at < next).reduce((sum, h) => sum + h.seconds, 0);
  });
  writeFileSync(join(workDir, 'frames', 'frames.json'), JSON.stringify({ frames, end, marks, rampAt, extraHolds }));
  // Where each step falls in the film: a hold counts from the moment it was asked for.
  const filmTime = (at: number) =>
    frames.reduce((sum, frame, index) => (frame.at < at ? sum + shown[index]! : sum), 0) + extraHolds.filter((h) => h.at < at).reduce((sum, h) => sum + h.seconds, 0);
  const timeline = marks.map((mark) => `${filmTime(mark.at).toFixed(2).padStart(5)} s  ${mark.step}`);
  log(`timeline:\n  ${timeline.join('\n  ')}`);
  writeFileSync(join(outDir, `timeline${SUFFIX}${VARIANT}${FOLD_SUFFIX}.txt`), timeline.join('\n') + '\n');
  const list = join(workDir, 'frames', 'frames.ffconcat');
  writeFileSync(list, concatList(frames, durations));
  // The frames are the window at AD_SCALE; the film is the measured part of it.
  const scale = AD_SCALE;
  const crop = `crop=${Math.round(frame.width * scale)}:${Math.round(frame.height * scale)}:${Math.round(frame.x * scale)}:${Math.round(frame.y * scale)}`;
  const mp4 = join(outDir, `${FILM.name}-edit${SUFFIX}-4x3${VARIANT}${FOLD_SUFFIX}.mp4`);
  // The hold ending's second is the last frame padded; the split ending's holds are in the list.
  const total = ENDING === 'hold' ? EDIT_SECONDS + HOLD_SECONDS : Math.round(durations.reduce((sum, each) => sum + each, 0) * FPS) / FPS;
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

  // Stills to look at without playing it: the first and last frames, and eight between (with the split
  // ending, eight across the edit, up to the pointer's move to Split); with the split ending, also the
  // divider at its widest each way, the half-and-half hold and the last hold.
  const stills = join(outDir, `frames${SUFFIX}${VARIANT}${FOLD_SUFFIX}`);
  rmSync(stills, { recursive: true, force: true });
  mkdirSync(stills, { recursive: true });
  const spread = ENDING === 'split' ? filmTime(marks.find((mark) => mark.step === 'end of the edit' || mark.step === 'pointer to the Split button')!.at) : total;
  const times = [0, ...Array.from({ length: 8 }, (_, i) => ((i + 1) * spread) / 9), total - 0.04].map((t, i) => ({ t, name: String(i).padStart(2, '0') }));
  if (ENDING === 'split') {
    const markAt = (step: string) => filmTime(marks.find((mark) => mark.step.startsWith(step))!.at);
    if (FOLD) times.push({ t: markAt('right column folded') + FOLD_BEAT / 2, name: 'split-0-column-folded' });
    times.push(
      { t: markAt('divider at its widest right') + SPLIT_DWELL / 2, name: 'split-1-right' },
      { t: markAt('divider at its widest left') + SPLIT_DWELL / 2, name: 'split-2-left' },
      { t: markAt('hold at 50 %') + HOLD_SECONDS / 2, name: 'split-3-half-hold' },
      { t: total - HOLD_SECONDS / 2, name: 'split-4-final-hold' },
    );
  }
  for (const { t, name } of times) ffmpeg(['-ss', t.toFixed(3), '-i', mp4, '-frames:v', '1', join(stills, `${name}-${t.toFixed(2)}s.png`)]);
  log(`stills: ${readdirSync(stills).join(', ')}`);

  // A copy of the recorder beside the film, to record it again from there.
  for (const name of ['reddit-ad.record.ts', 'reddit-ad.config.ts', 'reddit-ad-film.ts', `reddit-ad-${FILM.name}.ts`, ...(FILM.dataFiles ?? []), 'screen-recording.ts']) copyFileSync(join(here, name), join(outDir, name));
  if (!process.env.REDDIT_AD_KEEP_FRAMES) rmSync(join(workDir, 'frames'), { recursive: true, force: true });
  log(`done: ${(statSync(mp4).size / 1024 / 1024).toFixed(2)} MB`);
  expect(existsSync(mp4)).toBe(true);
});
