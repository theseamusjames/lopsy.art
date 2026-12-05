/**
 * Encodes the background previews off the page's thread. A preview drawn
 * on a 2D canvas was encoded with `convertToBlob` on the page, which waits
 * there for the GPU to finish drawing the picture (some 30 ms a preview,
 * longer while the page scrolls) before the browser encodes it: a dropped
 * frame for each preview made while the grid scrolls. The canvas is handed
 * to a small worker as an ImageBitmap instead (`transferToImageBitmap`,
 * which does not wait), and the worker draws and encodes it
 * (`preview-encode-worker.ts`). No pixels pass through TypeScript.
 *
 * One worker, made when first needed and ended after `idleMs` with nothing
 * to do. Where a worker cannot be made, or one fails, the page encodes as
 * before for the rest of the page load (a picture already handed to a
 * worker that failed is lost with it, and that encode fails).
 */

import { encodeWorkerOff } from '../develop-override';

export interface PreviewEncodeRequest {
  readonly id: number;
  readonly bitmap: ImageBitmap;
  readonly type: string;
  readonly quality: number | undefined;
  readonly colorSpace: PredefinedColorSpace;
}

export type PreviewEncodeReply = { readonly id: number; readonly blob: Blob } | { readonly id: number; readonly error: string };

/** What the encoder needs of a worker; tests give it a fake. */
export interface PreviewEncodeWorker {
  postMessage(message: PreviewEncodeRequest, transfer: Transferable[]): void;
  onmessage: ((event: MessageEvent<PreviewEncodeReply>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  terminate(): void;
}

/** What it needs of the canvas a preview was drawn on. */
export interface EncodableCanvas {
  convertToBlob(options?: ImageEncodeOptions): Promise<Blob>;
  transferToImageBitmap(): ImageBitmap;
}

export interface PreviewEncoderOptions {
  /** Makes the worker; throws where none can be made. */
  readonly spawn: () => PreviewEncodeWorker;
  readonly idleMs?: number;
}

export const PREVIEW_ENCODER_IDLE_MS = 10_000;

export interface PreviewEncoder {
  encode(canvas: EncodableCanvas, options: { readonly type: string; readonly quality?: number; readonly colorSpace: PredefinedColorSpace }): Promise<Blob>;
  /** Where the encodes went so far (development builds read it in e2e tests). */
  readonly counts: { worker: number; page: number };
}

export function createPreviewEncoder(options: PreviewEncoderOptions): PreviewEncoder {
  const idleMs = options.idleMs ?? PREVIEW_ENCODER_IDLE_MS;
  let worker: PreviewEncodeWorker | null = null;
  let broken = false;
  let nextId = 1;
  const waiting = new Map<number, { resolve: (blob: Blob) => void; reject: (error: Error) => void }>();
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  const counts = { worker: 0, page: 0 };

  const end = () => {
    worker?.terminate();
    worker = null;
  };
  const fail = (message: string) => {
    broken = true;
    end();
    for (const pending of waiting.values()) pending.reject(new Error(message));
    waiting.clear();
  };
  const idle = () => {
    if (idleTimer !== null) clearTimeout(idleTimer);
    idleTimer = waiting.size > 0 ? null : setTimeout(() => {
      idleTimer = null;
      if (waiting.size === 0) end();
    }, idleMs);
  };
  const ready = (): PreviewEncodeWorker | null => {
    if (broken) return null;
    if (worker) return worker;
    try {
      const made = options.spawn();
      made.onmessage = (event) => {
        const reply = event.data;
        const pending = waiting.get(reply.id);
        if (!pending) return;
        waiting.delete(reply.id);
        if ('blob' in reply) pending.resolve(reply.blob);
        else pending.reject(new Error(reply.error));
        idle();
      };
      made.onerror = (event) => {
        event.preventDefault();
        fail(event.message || 'The preview encoder worker failed');
      };
      worker = made;
      return made;
    } catch {
      broken = true;
      return null;
    }
  };

  return {
    counts,
    encode(canvas, { type, quality, colorSpace }) {
      const target = ready();
      if (!target) {
        counts.page += 1;
        return canvas.convertToBlob(quality === undefined ? { type } : { type, quality });
      }
      if (idleTimer !== null) clearTimeout(idleTimer);
      idleTimer = null;
      const id = nextId++;
      const bitmap = canvas.transferToImageBitmap();
      counts.worker += 1;
      return new Promise<Blob>((resolve, reject) => {
        waiting.set(id, { resolve, reject });
        target.postMessage({ id, bitmap, type, quality, colorSpace }, [bitmap]);
      });
    },
  };
}

declare global {
  interface Window {
    /** Development builds: where the background previews were encoded (`PreviewEncoder.counts`). */
    __photonamousPreviewEncodes?: { worker: number; page: number };
  }
}

/**
 * The page's preview encoder. A development build's `?encode-worker=off`
 * (develop-override.ts) keeps it on the page, as it does the export
 * encoders.
 */
export const previewEncoder: PreviewEncoder = createPreviewEncoder({
  spawn: () => {
    if (encodeWorkerOff || typeof Worker === 'undefined') throw new Error('No worker');
    return new Worker(new URL('./preview-encode-worker.ts', import.meta.url), { type: 'module' }) as unknown as PreviewEncodeWorker;
  },
});

if (import.meta.env.DEV && typeof window !== 'undefined') window.__photonamousPreviewEncodes = previewEncoder.counts;
