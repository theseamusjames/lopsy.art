/**
 * Whether this browser can write WebP files. A browser that cannot encode
 * a type gives a PNG instead, so the answer is a 1 × 1 canvas encoded as
 * `image/webp`, and whether the blob that comes back is one (Safari's is a
 * PNG today). Asked once a page load; the Export dialog offers WebP only
 * where the answer is yes.
 */

/** What an export that asked for WebP fails with where the browser gave another type. */
export const WEBP_CANNOT_WRITE = 'This browser cannot write WebP files. Choose JPEG or PNG.';

/** A canvas that encodes to a type, as `OffscreenCanvas.convertToBlob` or `HTMLCanvasElement.toBlob` do. */
export interface EncodingCanvas {
  encode(type: string): Promise<Blob | null>;
}

/** Makes the canvas the question is asked with; null where there is none. Test seam. */
export type EncodingCanvasFactory = () => EncodingCanvas | null;

function browserCanvas(): EncodingCanvas | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(1, 1);
    canvas.getContext('2d')?.fillRect(0, 0, 1, 1);
    return { encode: (type) => canvas.convertToBlob({ type }) };
  }
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  canvas.getContext('2d')?.fillRect(0, 0, 1, 1);
  return { encode: (type) => new Promise((resolve) => canvas.toBlob(resolve, type)) };
}

async function probe(make: EncodingCanvasFactory): Promise<boolean> {
  try {
    const canvas = make();
    if (!canvas) return false;
    const blob = await canvas.encode('image/webp');
    return blob?.type === 'image/webp';
  } catch {
    return false;
  }
}

let asked: Promise<boolean> | null = null;
/** The answer once it has come: null while it is being asked, or before. */
let known: boolean | null = null;
const listeners = new Set<() => void>();

/** Whether this browser can write WebP files. Asked once; `make` is for tests. */
export function canEncodeWebp(make: EncodingCanvasFactory = browserCanvas): Promise<boolean> {
  asked ??= probe(make).then((answer) => {
    known = answer;
    for (const listener of listeners) listener();
    return answer;
  });
  return asked;
}

/** The answer if it has come, else null (for `useSyncExternalStore`). */
export function webpSupport(): boolean | null {
  return known;
}

/** Calls `listener` when the answer comes, asking first if nobody has (for `useSyncExternalStore`). */
export function onWebpSupport(listener: () => void): () => void {
  listeners.add(listener);
  void canEncodeWebp();
  return () => {
    listeners.delete(listener);
  };
}

/** Forgets the answer, so a test can ask again with a canvas of its own. */
export function forgetWebpSupport(): void {
  asked = null;
  known = null;
}
