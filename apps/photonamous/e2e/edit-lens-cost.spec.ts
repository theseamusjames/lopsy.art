import { expect, test, type Page } from './test';
import { jpegSize } from './harness';
import { isHardwareGpu, suiteRenderer } from './gpu-args';
import { HELD, exportBytes, openFile, type RecipePatch, type ScreenHook } from './layer-resample';
import { renderCount } from './screen-pictures';
import { FALLOFF, LENS_SAMPLES_SKIP, Q2_OWN, Q2_SKIP, dngFiles, lensNote, lensResamples, lensSamples, lensSwitch, openSection, q2, setValue, sliderTrack } from './lens-page';

/**
 * What a lens resample costs (the Edit panel’s Lens corrections; what they
 * do is edit-lens.spec.ts), measured on the machine’s GPU only
 * (PHOTONAMOUS_GPU=hardware, as edit-speed.spec.ts), on the Leica Q2 DNG
 * from LOPSY_DNG_CAMERA_SAMPLES and the DNGs with a gain map in
 * LOPSY_DNG_LENS_SAMPLES. Each test skips without them.
 *
 * Tagged @measure: the gate (scripts/e2e-gate.mjs) leaves it out and the
 * nightly full suite runs it, where it skips without the machine’s GPU.
 */

/**
 * Notes each pointer move and the queues each WebGPU submit goes to, before
 * the app, as edit-speed.spec.ts does (its `instrument`, cut to what this
 * file reads).
 */
async function instrument(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const speed = { lastMove: 0, queues: new Set<{ onSubmittedWorkDone: () => Promise<void> }>(), onScreen: null as ((at: number) => void) | null };
    (window as unknown as { __speed: typeof speed }).__speed = speed;
    addEventListener('pointermove', (event) => (speed.lastMove = event.timeStamp), { capture: true });
    const queue = (globalThis as unknown as { GPUQueue?: { prototype: { submit: (...args: unknown[]) => unknown } } }).GPUQueue;
    if (queue) {
      const submit = queue.prototype.submit;
      queue.prototype.submit = function (this: { onSubmittedWorkDone: () => Promise<void> }, ...args: unknown[]) {
        speed.queues.add(this);
        return submit.apply(this, args);
      };
    }
  });
}

/** Wraps the render counts' `screen` (render-counts.ts) so the page knows when each live-view render starts. */
async function hookScreenRenders(page: Page): Promise<void> {
  await page.evaluate(() => {
    const speed = (window as unknown as { __speed: { onScreen: ((at: number) => void) | null; hooked?: boolean } }).__speed;
    if (speed.hooked) return;
    const counts = (window as unknown as { __lopsyRenderCounts?: Record<string, number> }).__lopsyRenderCounts;
    if (!counts) throw new Error('render counts are not on the window (a development build is needed)');
    let screen = counts.screen ?? 0;
    Object.defineProperty(counts, 'screen', {
      configurable: true,
      enumerable: true,
      get: () => screen,
      set: (value: number) => {
        screen = value;
        speed.onScreen?.(performance.now());
      },
    });
    speed.hooked = true;
  });
}

const round = (n: number): number => Math.round(n * 10) / 10;

function quantile(values: readonly number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return Number.NaN;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))] ?? Number.NaN;
}

const gaps = (times: readonly number[]): number[] => times.slice(1).map((t, i) => t - (times[i] ?? t));
const spread = (values: readonly number[]) => ({ median: round(quantile(values, 0.5)), p90: round(quantile(values, 0.9)) });

/** Waits until nothing renders for `quietMs`: the edit has settled. */
async function settle(page: Page, quietMs = 1500): Promise<void> {
  let last = '';
  let since = Date.now();
  const started = Date.now();
  while (Date.now() - started < 120_000) {
    const counts = await page.evaluate(() => JSON.stringify((window as unknown as { __lopsyRenderCounts?: unknown }).__lopsyRenderCounts ?? {}));
    if (counts !== last) {
      last = counts;
      since = Date.now();
    } else if (Date.now() - since >= quietMs) {
      return;
    }
    await page.waitForTimeout(200);
  }
  throw new Error('the Edit view did not settle');
}

/** One step of a slider, as one pointer move: from the move to the GPU done with the frame it caused, ms (WebGPU: every queue; WebGL: a one-pixel read). */
async function timeFrame(page: Page, act: () => Promise<void>): Promise<number | null> {
  await page.evaluate((renderer) => {
    type Speed = { lastMove: number; queues: Set<{ onSubmittedWorkDone: () => Promise<void> }>; onScreen: ((at: number) => void) | null; frame: Promise<number | null> };
    const speed = (window as unknown as { __speed: Speed }).__speed;
    speed.frame = new Promise((resolve) => {
      const timer = setTimeout(() => {
        speed.onScreen = null;
        resolve(null);
      }, 5000);
      speed.onScreen = () => {
        speed.onScreen = null;
        clearTimeout(timer);
        speed.queues.clear();
        void Promise.resolve().then(async () => {
          if (renderer === 'wgpu') {
            await Promise.all([...speed.queues].map((q) => q.onSubmittedWorkDone()));
          } else {
            const canvas = document.querySelector('[data-testid="edit-canvas"]');
            const gl = canvas instanceof HTMLCanvasElement ? canvas.getContext('webgl2') : null;
            if (!gl) throw new Error('no WebGL context on the Edit view canvas');
            const type = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE) as number;
            const format = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_FORMAT) as number;
            const pixel = type === gl.FLOAT ? new Float32Array(4) : type === gl.HALF_FLOAT ? new Uint16Array(4) : new Uint8Array(4);
            gl.readPixels(0, 0, 1, 1, format, type, pixel);
          }
          resolve(performance.now() - speed.lastMove);
        });
      };
    });
  }, suiteRenderer);
  await act();
  return page.evaluate(() => (window as unknown as { __speed: { frame: Promise<number | null> } }).__speed.frame);
}

/** Steps of a slider one at a time, each waited for: the median and 90th percentile of a step's time to its frame done. */
async function stepFrames(page: Page, section: string, name: string, count = 20): Promise<{ median: number; p90: number; frames: number }> {
  await hookScreenRenders(page);
  const track = await sliderTrack(page, section, name);
  const a = track.at(0.55);
  const b = track.at(0.6);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y);
  await settle(page, 800);
  const frames: number[] = [];
  for (let i = 0; i < count; i++) {
    const to = i % 2 === 0 ? a : b;
    const frame = await timeFrame(page, () => page.mouse.move(to.x, to.y));
    if (frame !== null) frames.push(frame);
    // The picture shown and the GPU free before the next step.
    await settle(page, 300);
  }
  await page.mouse.up();
  await settle(page);
  return { ...spread(frames), frames: frames.length };
}

interface TraceEvent {
  readonly name: string;
  readonly ph: string;
  readonly ts: number;
  readonly cat?: string;
  readonly id?: string;
  readonly id2?: { local?: string; global?: string };
  readonly args?: Record<string, unknown>;
}

/** The frames Chromium presented between the drag's two marks, from a trace (as edit-speed.spec.ts `presentedFrames`), ms from the first. */
function presentedFrames(trace: Buffer): number[] | null {
  const events = (JSON.parse(trace.toString()) as { traceEvents: TraceEvent[] }).traceEvents;
  const mark = (name: string) => events.find((e) => e.name === name && (e.cat ?? '').includes('blink.user_timing'))?.ts;
  const from = mark('lens-drag-start');
  const to = mark('lens-drag-end');
  if (from === undefined || to === undefined) return null;
  const states = new Map<string, string>();
  const times: number[] = [];
  for (const event of events) {
    if (event.name !== 'PipelineReporter') continue;
    const id = event.id ?? event.id2?.local ?? event.id2?.global ?? '';
    const reporter = (event.args?.frame_reporter ?? event.args?.chrome_frame_reporter) as { state?: string } | undefined;
    if (event.ph === 'b' && reporter?.state) states.set(id, reporter.state);
    if (event.ph !== 'e' || event.ts < from || event.ts > to) continue;
    if ((states.get(id) ?? reporter?.state ?? '') === 'STATE_PRESENTED_ALL') times.push((event.ts - from) / 1000);
  }
  return times.sort((a, b) => a - b);
}

const DRAG_MOVES = Number(process.env.LENS_DRAG_MOVES ?? 360);
const DRAG_MOVE_MS = 8;

/**
 * One continuous drag, as edit-speed.spec.ts `dragSeries` makes it: a
 * pointer move every 8 ms, back and forth along the track, sent without
 * waiting for the page. Answers the frames Chromium presented (a trace),
 * the screen's renders (the pictures) a second, each one's time on the GPU,
 * the most on the GPU at once, and the lens resamples and the plain
 * turns (Straighten with no lens correction) the drag caused. Without
 * `isTraced` no trace is taken and the frames presented are not known:
 * the page's animation frames say whether it kept the display's rate.
 */
async function dragSeries(page: Page, section: string, name: string, isTraced = true): Promise<Record<string, unknown>> {
  await hookScreenRenders(page);
  const track = await sliderTrack(page, section, name);
  await settle(page);
  const xAt = (i: number) => {
    const phase = (i % 120) / 60;
    return track.at(0.35 + 0.4 * (phase <= 1 ? phase : 2 - phase));
  };
  const browser = page.context().browser();
  if (!browser) throw new Error('no browser');
  if (isTraced) await browser.startTracing(page, { categories: ['benchmark', 'cc', 'viz', 'gpu', 'input', 'blink.user_timing', 'disabled-by-default-devtools.timeline.frame'] });
  const cdp = await page.context().newCDPSession(page);
  await page.mouse.move(xAt(0).x, xAt(0).y);
  await page.mouse.down();
  await page.mouse.move(xAt(1).x, xAt(1).y);
  await page.waitForTimeout(400);
  const resamplesBefore = await lensResamples(page);
  const turnsBefore = await renderCount(page, 'turns');
  await page.evaluate((renderer) => {
    type Render = { start: number; done: number };
    const speed = (window as unknown as { __speed: { queues: Set<{ onSubmittedWorkDone: () => Promise<void> }>; onScreen: ((at: number) => void) | null; renders: Render[]; start: number; frames: number; isDragging: boolean } }).__speed;
    speed.renders = [];
    speed.start = performance.now();
    // The page's own animation frames: the display's rate, or less when something holds them.
    speed.frames = 0;
    speed.isDragging = true;
    const frame = () => {
      if (!speed.isDragging) return;
      speed.frames += 1;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    const gl = renderer === 'webgl' ? ((document.querySelector('[data-testid="edit-canvas"]') as HTMLCanvasElement | null)?.getContext('webgl2') ?? null) : null;
    speed.onScreen = (start: number) => {
      const render = { start, done: 0 };
      speed.renders.push(render);
      speed.queues.clear();
      void Promise.resolve().then(async () => {
        if (renderer === 'wgpu') {
          await Promise.all([...speed.queues].map((q) => q.onSubmittedWorkDone()));
          render.done = performance.now();
        } else if (gl) {
          const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          gl.flush();
          if (!sync) return;
          const poll = () => {
            if (gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.SIGNALED) {
              render.done = performance.now();
              gl.deleteSync(sync);
            } else setTimeout(poll, 1);
          };
          poll();
        }
      });
    };
    performance.mark('lens-drag-start');
  }, suiteRenderer);
  const sent: Promise<unknown>[] = [];
  const started = Date.now();
  for (let i = 2; i < DRAG_MOVES + 2; i++) {
    const at = xAt(i);
    sent.push(cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y, button: 'left', buttons: 1 }));
    const wait = started + (i - 1) * DRAG_MOVE_MS - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  }
  await Promise.all(sent);
  const watch = await page.evaluate(() => {
    const speed = (window as unknown as { __speed: { onScreen: unknown; renders: { start: number; done: number }[]; start: number; frames: number; isDragging: boolean } }).__speed;
    speed.onScreen = null;
    speed.isDragging = false;
    performance.mark('lens-drag-end');
    return { renders: speed.renders, frames: speed.frames, seconds: (performance.now() - speed.start) / 1000 };
  });
  const resamplesDuring = await lensResamples(page);
  const turnsDuring = await renderCount(page, 'turns');
  const last = xAt(DRAG_MOVES + 1);
  await page.mouse.move(last.x, last.y);
  const shown = await track.slider.inputValue();
  await page.mouse.up();
  await cdp.detach();
  const trace = isTraced ? await browser.stopTracing() : null;
  await settle(page);
  const kept = await track.slider.inputValue();
  expect(kept, 'the value let go of is the value kept').toBe(shown);
  const presented = trace ? presentedFrames(trace) : null;
  const gpu = watch.renders.filter((r) => r.done > 0).map((r) => r.done - r.start);
  const inFlight = Math.max(0, ...watch.renders.map((r) => watch.renders.filter((o) => o.start <= r.start && (o.done === 0 || o.done > r.start)).length));
  return {
    seconds: round(watch.seconds),
    animationFramesPerSecond: round(watch.frames / watch.seconds),
    presentedFrames: presented?.length ?? null,
    presentedPerSecond: presented ? round(presented.length / watch.seconds) : null,
    presentedGap: presented ? spread(gaps(presented)) : null,
    picturesPerSecond: round(watch.renders.length / watch.seconds),
    gpuPerPicture: spread(gpu),
    picturesOnGpuMax: inFlight,
    // The document the series ended on: after an Angle drag on the working image it is the full size.
    document: await screenSize(page),
    lensResamples: resamplesBefore === null || resamplesDuring === null ? null : resamplesDuring - resamplesBefore,
    turns: turnsBefore === null || turnsDuring === null ? null : turnsDuring - turnsBefore,
  };
}

/** A full-size JPEG through the export renderer with `patch`: how long it took, ms, and its size. */
async function timedExport(page: Page, patch: RecipePatch): Promise<{ ms: number; size: string }> {
  const started = Date.now();
  const bytes = await exportBytes(page, { format: 'jpeg', quality: 0.9, metadata: 'none' }, patch);
  const ms = Date.now() - started;
  const size = jpegSize(new Uint8Array(bytes));
  return { ms, size: size ? `${size.width}x${size.height}` : '?' };
}

/** The screen engine's document and whether the full size is in. */
async function screenSize(page: Page): Promise<string> {
  return page.evaluate(() => {
    const hook = (window as unknown as { __photonamousScreenEngine?: ScreenHook }).__photonamousScreenEngine;
    const size = hook?.documentSize();
    return `${size?.width ?? 0}x${size?.height ?? 0}`;
  });
}

/**
 * Opens `file` held on its working image ('working') or at its full size
 * ('full': the load the Edit view starts by itself, waited for), in a
 * window the size edit-speed.spec.ts measures in.
 */
async function openToMeasure(page: Page, file: string, size: 'working' | 'full'): Promise<void> {
  await page.setViewportSize({ width: 2560, height: 1440 });
  await openFile(page, file, size === 'working' ? HELD : '');
  if (size === 'full') await page.waitForFunction(() => (window as unknown as { __photonamousScreenEngine?: ScreenHook }).__photonamousScreenEngine?.isSettled() === true, undefined, { timeout: 5 * 60_000 });
  await settle(page);
}

/**
 * The drags measured on one photo at one size: an Exposure drag (the
 * picture alone, the baseline), a Distortion drag (a lens resample and
 * the picture), and Straighten's Angle with the lens on and off (with it
 * the lens pass turns the photo; without it the affine transform, as
 * before lens corrections). Each also once a step at a time, for the GPU
 * time of one step's work.
 */
async function measureDrags(page: Page, label: string, file: string, size: 'working' | 'full'): Promise<void> {
  await openToMeasure(page, file, size);
  const document = await screenSize(page);
  const print = (what: string, result: unknown) => console.log(`LENS SPEED ${JSON.stringify({ renderer: suiteRenderer, photo: label, size, document, what, ...(result as object) })}`);
  print('step Exposure', await stepFrames(page, 'Tone', 'Exposure'));
  print('step Distortion', await stepFrames(page, 'Lens corrections', 'Distortion'));
  print('drag Exposure', await dragSeries(page, 'Tone', 'Exposure'));
  print('drag Distortion', await dragSeries(page, 'Lens corrections', 'Distortion'));
  print('drag Angle, lens on', await dragSeries(page, 'Straighten', 'Angle'));
  await openSection(page, 'Lens corrections');
  await lensSwitch(page).click();
  await setValue(page, 'Distortion', '0');
  print('drag Angle, lens off', await dragSeries(page, 'Straighten', 'Angle'));
}

/**
 * Straighten alone (no lens correction: the plain turn), with no trace
 * taken, on one photo at one size: the page's animation frames say whether
 * it kept the display's rate. Once an Angle drag on the working image is
 * let go the photo goes to its full size (the preview is made, and the
 * straightened crop leaves the working image smaller than the preview),
 * so every series prints the document it ended on, and the working size
 * is measured here, by the first Angle drag on a photo just opened.
 */
async function measureStraightenAlone(page: Page, label: string, file: string, size: 'working' | 'full'): Promise<void> {
  await openToMeasure(page, file, size);
  await openSection(page, 'Lens corrections');
  await lensSwitch(page).click();
  const print = (what: string, result: unknown) => console.log(`LENS SPEED ${JSON.stringify({ renderer: suiteRenderer, photo: label, size, what, ...(result as object) })}`);
  print('drag Exposure, lens off, no trace', await dragSeries(page, 'Tone', 'Exposure', false));
  print('drag Angle, lens off, no trace', await dragSeries(page, 'Straighten', 'Angle', false));
}

/**
 * Perspective's Vertical on one photo at one size: alone (the file's lens
 * data off, so the pass does the perspective and nothing else), untraced
 * first on the photo just opened (the working size is only that drag's:
 * `measureStraightenAlone`), then traced for the frames presented, then
 * with the file's lens data on as well.
 */
async function measurePerspective(page: Page, label: string, file: string, size: 'working' | 'full'): Promise<void> {
  await openToMeasure(page, file, size);
  await openSection(page, 'Lens corrections');
  await lensSwitch(page).click();
  const print = (what: string, result: unknown) => console.log(`LENS SPEED ${JSON.stringify({ renderer: suiteRenderer, photo: label, size, what, ...(result as object) })}`);
  print('drag Vertical, lens off, no trace', await dragSeries(page, 'Perspective', 'Vertical', false));
  print('drag Vertical, lens off', await dragSeries(page, 'Perspective', 'Vertical'));
  print('drag Horizontal, lens off, no trace', await dragSeries(page, 'Perspective', 'Horizontal', false));
  print('drag Exposure, perspective set, no trace', await dragSeries(page, 'Tone', 'Exposure', false));
  await openSection(page, 'Lens corrections');
  await lensSwitch(page).click();
  print('drag Vertical, lens on, no trace', await dragSeries(page, 'Perspective', 'Vertical', false));
}

test.describe('what a lens resample costs', { tag: '@measure' }, () => {
  test.setTimeout(40 * 60_000);

  test('drags at the working size and at full size, the Leica Q2', async ({ page }) => {
    test.skip(!isHardwareGpu, 'Measures on the machine’s GPU: run with PHOTONAMOUS_GPU=hardware');
    test.skip(!q2, Q2_SKIP);
    await instrument(page);
    await measureDrags(page, 'Leica Q2', q2 ?? '', 'working');
    await measureDrags(page, 'Leica Q2', q2 ?? '', 'full');
  });

  test('Straighten alone, untraced, at the working size and at full size, the Leica Q2', async ({ page }) => {
    test.skip(!isHardwareGpu, 'Measures on the machine’s GPU: run with PHOTONAMOUS_GPU=hardware');
    test.skip(!q2, Q2_SKIP);
    await instrument(page);
    await measureStraightenAlone(page, 'Leica Q2', q2 ?? '', 'working');
    await measureStraightenAlone(page, 'Leica Q2', q2 ?? '', 'full');
  });

  test('Perspective’s sliders at the working size and at full size, the Leica Q2', async ({ page }) => {
    test.skip(!isHardwareGpu, 'Measures on the machine’s GPU: run with PHOTONAMOUS_GPU=hardware');
    test.skip(!q2, Q2_SKIP);
    await instrument(page);
    await measurePerspective(page, 'Leica Q2', q2 ?? '', 'working');
    await measurePerspective(page, 'Leica Q2', q2 ?? '', 'full');
  });

  test('a full-size export with the lens on and off, the Leica Q2', async ({ page }) => {
    test.skip(!isHardwareGpu, 'Measures on the machine’s GPU: run with PHOTONAMOUS_GPU=hardware');
    test.skip(!q2, Q2_SKIP);
    await openFile(page, q2 ?? '', HELD);
    // The first export loads the photo at its own size in the export renderer; the rest are timed in turn.
    const off = { lens: { profile: false, distortion: 0, vignetting: 0, fringes: 0 } };
    const warm = await timedExport(page, off);
    const exports: Record<string, { ms: number; size: string }[]> = { lensOff: [], lensOn: [] };
    for (let i = 0; i < 3; i++) {
      exports.lensOff?.push(await timedExport(page, off));
      exports.lensOn?.push(await timedExport(page, {}));
    }
    console.log(`LENS SPEED ${JSON.stringify({ renderer: suiteRenderer, photo: 'Leica Q2', what: 'full-size JPEG export', firstExport: warm, ...exports })}`);
    for (const e of [...(exports.lensOff ?? []), ...(exports.lensOn ?? [])]) expect(e.size).toBe(`${Q2_OWN.width}x${Q2_OWN.height}`);
  });

  test('drags on each file with a gain map, at the working size and at full size', async ({ page }) => {
    test.skip(!isHardwareGpu, 'Measures on the machine’s GPU: run with PHOTONAMOUS_GPU=hardware');
    test.skip(!lensSamples, LENS_SAMPLES_SKIP);
    // Every DNG in the folder whose lens data corrects light fall-off (a phone's, a drone's).
    const files: string[] = [];
    for (const file of dngFiles(lensSamples ?? '')) {
      try {
        await openFile(page, file, HELD);
      } catch (err) {
        console.log(`a DNG in LOPSY_DNG_LENS_SAMPLES did not open: ${String(err).split('\n')[0]}`);
        continue;
      }
      await openSection(page, 'Lens corrections');
      const note = await lensNote(page);
      console.log(`${file.split('/').at(-1) ?? ''}: ${note}`);
      if (note.includes(FALLOFF)) files.push(file);
    }
    test.skip(files.length === 0, `no DNG in LOPSY_DNG_LENS_SAMPLES corrects ${FALLOFF}`);
    await instrument(page);
    for (const file of files) {
      const label = file.split('/').at(-1) ?? '';
      await measureDrags(page, label, file, 'working');
      await measureDrags(page, label, file, 'full');
    }
  });
});
