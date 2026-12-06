/**
 * The engine's exports whose type differs between its two builds, typed
 * for both. The app imports the glue as `@lopsy/engine-web/pkg/lopsy_wasm`,
 * whose declarations are the WebGL build's: there `createEngine` returns an
 * engine and every readback its value. On the wgpu build `createEngine`
 * returns a Promise and a readback may answer with a parked command
 * (engine/hosts/wasm/src/readback.rs). Everything else is the same on both,
 * and is imported from the glue directly; these are imported from here
 * (eslint.config.js enforces it), so a missing `await` is a type error.
 */

import {
  createEngine as rawCreateEngine,
  detectPerspectiveLines as rawDetectPerspectiveLines,
  readAutoMonochromeMix as rawReadAutoMonochromeMix,
  readDevelopHistogram as rawReadDevelopHistogram,
  readDevelopHueShares as rawReadDevelopHueShares,
  readHeldExportF32 as rawReadHeldExportF32,
  readHeldExportU16 as rawReadHeldExportU16,
  readHeldExportU8 as rawReadHeldExportU8,
  readHdrHistogram as rawReadHdrHistogram,
  readRenderedF32 as rawReadRenderedF32,
  readSceneNeutral as rawReadSceneNeutral,
  readSceneStatistics as rawReadSceneStatistics,
  rendererName as rawRendererName,
  resumeTask,
  sampleColorLater as rawSampleColorLater,
  sampleMaskReference as rawSampleMaskReference,
  findSpotSource as rawFindSpotSource,
  sampleNeutralWhiteBalance as rawSampleNeutralWhiteBalance,
  type Engine,
} from '@lopsy/engine-web/pkg/lopsy_wasm';
import { createReadbackQueue } from '@lopsy/engine-web/readback-order';
import type { Renderer } from './renderer-choice';

/** A new engine drawing into `canvas`. Await it: on WebGPU the device comes through a Promise. */
export async function createEngine(canvas: HTMLCanvasElement): Promise<Engine> {
  const made: Engine | Promise<Engine> = rawCreateEngine(canvas);
  return made;
}

/** Which build is running. Only known once the wasm is initialized. */
export function rendererName(): Renderer {
  return rawRendererName() === 'wgpu' ? 'wgpu' : 'webgl';
}

/** Engines freed through `freeEngine`: a parked readback of one is dropped, not resumed. */
const freed = new WeakSet<Engine>();

/** Frees an engine, marked first so its parked readbacks are dropped. Every engine is freed through this. */
export function freeEngine(engine: Engine): void {
  freed.add(engine);
  engine.free();
}

function isFreed(engine: Engine): boolean {
  return freed.has(engine);
}

const readbacks = createReadbackQueue<Engine>(resumeTask, isFreed);

/**
 * An export declared with `deferred_readback_export!` is typed `any` in the
 * glue: on either build it answers its value or a parked command, which
 * `asyncReadback` waits out (on WebGL its read sits in a pixel-pack buffer
 * behind a fence until the GPU has caught up, `gpu/webgl/read.rs`). This
 * gives the value its type back, as Lopsy's `answersLater` does.
 */
export function answersLater<Args extends [Engine, ...unknown[]], Result>(read: (...args: Args) => unknown): (...args: Args) => Result {
  return read as (...args: Args) => Result;
}

/**
 * The pixel readout's one pixel. Nothing is changed with what it reads,
 * so it need not wait its turn. Like every statistics read and picker
 * here, it answers later on both builds: on WebGL its read waits for a
 * fence instead of blocking on the GPU's backlog (#1897, #1898).
 */
export const sampleColor = readbacks.asyncReadback(answersLater<[Engine, number, number, number], Uint8Array>(rawSampleColorLater), 'any-time');
/**
 * The histogram (4 × 256 bins) of the composite as last rendered. It
 * changes nothing in the document, so it need not wait its turn (the
 * engine's doc comment says to wrap it with 'any-time').
 */
export const readDevelopHistogram = readbacks.asyncReadback(answersLater<[Engine], Uint32Array>(rawReadDevelopHistogram), 'any-time');
/**
 * What the rendered picture is made of, by hue (9 floats adding up to 1:
 * Color by hue's eight bands, then neutral), from the image the histogram
 * is binned from. It changes nothing in the document.
 */
export const readDevelopHueShares = readbacks.asyncReadback(answersLater<[Engine], Float32Array>(rawReadDevelopHueShares), 'any-time');
/**
 * The white balance picker's answer. It composites the layers again to read
 * them, which replaces the frame in the composite, so it waits its turn.
 */
export const sampleNeutralWhiteBalance = readbacks.asyncReadback(answersLater<[Engine, number, number, number], Float32Array>(rawSampleNeutralWhiteBalance));
/**
 * The range pickers' answer, `[L, a, b]` of the photo before any edit around
 * a point. It composites the layers again to read them, so it waits its turn.
 */
export const sampleMaskReference = readbacks.asyncReadback(answersLater<[Engine, number, number, number], Float32Array>(rawSampleMaskReference));
/**
 * A spot fix's automatic source, `[dx, dy]` in document pixels or empty, chosen
 * on the photo before any edit. It composites the layers again to read them,
 * so it waits its turn.
 */
export const findSpotSource = readbacks.asyncReadback(answersLater<[Engine, Float32Array | number[]], Float32Array>(rawFindSpotSource));
/**
 * Auto tone's scene statistics (8 floats). It renders a live frame of the
 * engine's current state and changes nothing in the document, so it need
 * not wait its turn.
 */
export const readSceneStatistics = readbacks.asyncReadback(answersLater<[Engine], Float32Array>(rawReadSceneStatistics), 'any-time');
/**
 * Auto white balance's measurement of a photo that is not RAW (5 floats:
 * the shares measured, then the neutral's linear Rec. 2020 colour). It
 * renders a live frame and changes nothing in the document, so it need not
 * wait its turn.
 */
export const readSceneNeutral = readbacks.asyncReadback(answersLater<[Engine], Float32Array>(rawReadSceneNeutral), 'any-time');
/** Auto's black and white mix (8 floats), from the same scene image: as `readSceneStatistics`, any time. */
export const readAutoMonochromeMix = readbacks.asyncReadback(answersLater<[Engine], Float32Array>(rawReadAutoMonochromeMix), 'any-time');
/**
 * Perspective Auto's lines (31 floats): the photo's layer read small and
 * its straight lines found. It draws no frame and changes nothing in the
 * document, so it need not wait its turn.
 */
export const detectPerspectiveLines = readbacks.asyncReadback(answersLater<[Engine, string, boolean], Float32Array>(rawDetectPerspectiveLines), 'any-time');
/** The HDR histogram (4 × 256 bins up to a peak). It changes nothing in the document. */
export const readHdrHistogram = readbacks.asyncReadback(answersLater<[Engine, number], Uint32Array>(rawReadHdrHistogram), 'any-time');
/**
 * The last live frame as rendered with the working space (linear Rec. 2020,
 * unclamped f32 RGBA at the document's size), drawn first if stale. It
 * changes nothing in the document (the engine's doc comment says to wrap
 * it with 'any-time'). Development builds read it for the RAW parity
 * fingerprints (e2e/raw-parity.spec.ts).
 */
export const readRenderedF32 = readbacks.asyncReadback(rawReadRenderedF32, 'any-time');
/**
 * A rectangle of an export picture the engine holds (`holdExport`): a
 * strip of a whole export, or a tile's kept part, for the encoder worker
 * (encode/) to assemble. 16-bit RGBA, HDR linear Rec. 2020 f32, or RGBA8
 * sRGB. The hold re-composited; these read only what it holds, in turn
 * after it.
 */
export const readHeldExportU16 = readbacks.asyncReadback(rawReadHeldExportU16);
export const readHeldExportF32 = readbacks.asyncReadback(rawReadHeldExportF32);
export const readHeldExportU8 = readbacks.asyncReadback(rawReadHeldExportU8);

/** Readbacks out, as Lopsy's `parkedReadbackCount`: always 0 on WebGL. */
export function parkedReadbackCount(): number {
  return readbacks.parkedCount();
}

declare global {
  interface Window {
    /** Development builds: `parkedReadbackCount`, for e2e tests that act while a read is out. */
    __photonamousParkedReads?: () => number;
  }
}

if (import.meta.env.DEV && typeof window !== 'undefined') window.__photonamousParkedReads = parkedReadbackCount;
