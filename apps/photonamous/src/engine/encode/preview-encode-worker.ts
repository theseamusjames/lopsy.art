/// <reference lib="webworker" />

/**
 * The preview encoder's worker (preview-encoder.ts): draws a picture the
 * page drew on a 2D canvas (handed over as an ImageBitmap, never as
 * pixels) on a canvas of its own, in the same colour space, and has the
 * browser encode it. The wait for the GPU to finish the picture, and the
 * encode, happen here instead of on the page's thread.
 */

import type { PreviewEncodeReply, PreviewEncodeRequest } from './preview-encoder';

declare const self: DedicatedWorkerGlobalScope;

self.onmessage = (event: MessageEvent<PreviewEncodeRequest>) => {
  const { id, bitmap, type, quality, colorSpace } = event.data;
  void encode(bitmap, type, quality, colorSpace).then(
    (blob) => self.postMessage({ id, blob } satisfies PreviewEncodeReply),
    (error: unknown) => self.postMessage({ id, error: error instanceof Error && error.message ? error.message : String(error) } satisfies PreviewEncodeReply),
  );
};

async function encode(bitmap: ImageBitmap, type: string, quality: number | undefined, colorSpace: PredefinedColorSpace): Promise<Blob> {
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    // The same space as the page's canvas, so drawImage copies the numbers and converts nothing.
    const ctx = canvas.getContext('2d', { colorSpace });
    if (!ctx) throw new Error(`This browser cannot hold a ${bitmap.width} × ${bitmap.height} picture to encode`);
    ctx.drawImage(bitmap, 0, 0);
    return await canvas.convertToBlob(quality === undefined ? { type } : { type, quality });
  } finally {
    bitmap.close();
  }
}
