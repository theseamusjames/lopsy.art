/// <reference lib="webworker" />

/**
 * Decode worker: the RAW interface for every format, and the whole-picture
 * decodes the page would otherwise run on its own thread (the baked RAW
 * decode, a PNG at its own depth; review 6.12). Runs a private instance of
 * the engine's WASM module, instantiated from the module the main thread
 * compiled, and only calls its pure decode functions: no engine, no GPU.
 *
 * The module is whichever build the page runs, and the JS glue must be that
 * build's: the init message says which, and only that glue is loaded. The
 * glue is imported by its file name (`.js`) so the page's renderer selector
 * (vite.config.ts) does not stand in for it.
 */

import type { DecodedPicture, RawRenderedBand } from '@lopsy/engine-web/pkg/lopsy_wasm.js';
import type { DecodedPixels, RawBandPixels, RawWorkerRequest, RawWorkerResponse } from './raw-worker-protocol';
import { checkEngineAbi } from '../engine-abi';

/** What this worker calls: the same on both builds, unlike the glue's engine exports. */
type Glue = Pick<
  typeof import('@lopsy/engine-web/pkg/lopsy_wasm.js'),
  'engineAbi' | 'decodePngPicture' | 'decodeRawBaked' | 'rawPrepare' | 'rawRenderFinishedBand' | 'rawRenderLinearBand' | 'rawRenderScaledBand'
> & { initSync(module: { module: WebAssembly.Module }): unknown };

let glue: Promise<Glue> | null = null;

async function loadGlue(req: Extract<RawWorkerRequest, { kind: 'init' }>): Promise<Glue> {
  const loaded: Glue = req.renderer === 'wgpu' ? await import('@lopsy/engine-web/pkg-wgpu/lopsy_wasm.js') : await import('@lopsy/engine-web/pkg/lopsy_wasm.js');
  loaded.initSync({ module: req.module });
  checkEngineAbi(loaded);
  return loaded;
}

declare const self: DedicatedWorkerGlobalScope;

function reply(message: RawWorkerResponse, transfer: Transferable[] = []): void {
  self.postMessage(message, transfer);
}

/** The band's place and pixels, as half floats with `halves`, freed after. */
function takeBand(band: RawRenderedBand, halves: boolean): RawBandPixels {
  try {
    return { x: band.x, y: band.y, width: band.width, height: band.height, pixels: halves ? band.takeHalves() : band.takePixels() };
  } finally {
    band.free();
  }
}

function takePicture(picture: DecodedPicture): DecodedPixels {
  try {
    const pixels = picture.isHalves ? picture.takeHalves() : picture.takePixels();
    return { width: picture.width, height: picture.height, metaJson: picture.metaJson ?? null, pixels };
  } finally {
    picture.free();
  }
}

/** The description's `clipLevels`, or none (then every pixel is measured). */
function clipLevelsOf(describeJson: string): Float32Array {
  const description: unknown = JSON.parse(describeJson);
  const clip = typeof description === 'object' && description !== null ? (description as Record<string, unknown>).clipLevels : undefined;
  const isLevels = Array.isArray(clip) && clip.length === 3 && clip.every((v) => typeof v === 'number' && Number.isFinite(v));
  return isLevels ? Float32Array.from(clip as number[]) : new Float32Array(0);
}

/**
 * Auto white balance of the binned frame without its clipped pixels: the
 * decode may reconstruct clipped highlights, and those are not
 * measurements of a neutral.
 */
function autoWbRatio(binned: RawRenderedBand, describeJson: string): [number, number, number] {
  const [r = 1, g = 1, b = 1] = binned.autoWhiteBalance(clipLevelsOf(describeJson));
  return [r, g, b];
}

function handle(wasm: Glue, req: Exclude<RawWorkerRequest, { kind: 'init' }>): void {
  if (req.kind === 'prepare') {
    const prepared = wasm.rawPrepare(req.data);
    try {
      const { format, describeJson, paramsJson } = prepared;
      // Bin from the plane the prepared result still holds: binning after
      // takePlane would copy the plane (160 MB for a 40 MP file) back into the module.
      let binned: RawBandPixels | null = null;
      let autoWb: [number, number, number] | null = null;
      if (req.binnedLongEdge !== null) {
        const band = prepared.binnedLinear(req.binnedLongEdge);
        // Measured before its pixels leave the module.
        autoWb = autoWbRatio(band, describeJson);
        binned = takeBand(band, req.halves);
      }
      const plane = prepared.takePlane();
      const transfer: Transferable[] = [plane.buffer];
      if (binned) transfer.push(binned.pixels.buffer);
      reply({ kind: 'prepared', id: req.id, format, describeJson, paramsJson, plane, binned, autoWbRatio: autoWb }, transfer);
    } finally {
      prepared.free();
    }
    return;
  }
  if (req.kind === 'baked' || req.kind === 'png') {
    const decoded = req.kind === 'baked' ? wasm.decodeRawBaked(req.data, req.maxSide, req.halves) : wasm.decodePngPicture(req.data, req.halves);
    const picture = decoded ? takePicture(decoded) : null;
    reply({ kind: 'picture', id: req.id, picture }, picture ? [picture.pixels.buffer] : []);
    return;
  }
  const { scaled, window } = req;
  const render = req.linear ? wasm.rawRenderLinearBand : wasm.rawRenderFinishedBand;
  const rendered = scaled
    ? wasm.rawRenderScaledBand(req.format, req.src, req.paramsJson, req.y0, req.y1, req.srcY0, req.srcY1, scaled.dstWidth, scaled.dstHeight, scaled.d0, scaled.d1, req.linear)
    : render(req.format, req.src, req.paramsJson, req.y0, req.y1, req.srcY0, req.srcY1);
  // Only a tile's window leaves the worker (review 6.10): the band is rendered whole rows wide.
  if (window) rendered.cropTo(window.x, window.y, window.width, window.height);
  const band = takeBand(rendered, req.halves);
  reply({ kind: 'band', id: req.id, index: req.index, ...band }, [band.pixels.buffer]);
}

/** The engine's error code on a thrown error (review 9.8), read defensively: a string, or none. */
function codeOf(err: unknown): string | null {
  const code: unknown = typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
  return typeof code === 'string' && code !== '' ? code : null;
}

/** Whether the module itself failed: its instance is not used again (review 3.3). */
let isTrapped = false;

function replyError(id: number | null, err: unknown): void {
  const trapped = err instanceof WebAssembly.RuntimeError;
  reply({ kind: 'error', id, message: err instanceof Error ? err.message : String(err), code: codeOf(err), trapped });
  if (trapped) {
    isTrapped = true;
    // A trapped instance's memory and state are unknown: this worker ends, and its owner ends it too.
    self.close();
  }
}

// Requests arrive before the glue has loaded; each waits for it, in order.
self.onmessage = (e: MessageEvent<RawWorkerRequest>) => {
  const req = e.data;
  if (req.kind === 'init') {
    glue = loadGlue(req);
    glue.catch((err: unknown) => replyError(null, err));
    return;
  }
  if (!glue || isTrapped) {
    replyError(req.id, new Error('The decode worker was asked to decode before it was given the engine'));
    return;
  }
  glue.then((wasm) => handle(wasm, req)).catch((err: unknown) => replyError(req.id, err));
};
