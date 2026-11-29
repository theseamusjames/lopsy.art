import { expect, type Page } from './test';

/** One chunk of a WebP's RIFF container: its type and payload. */
export interface WebpChunk {
  readonly type: string;
  readonly data: Buffer;
}

/** A WebP's chunks, after checking it is a RIFF/WEBP file whose RIFF size is its length. */
export function webpChunks(bytes: Buffer): WebpChunk[] {
  expect(bytes.subarray(0, 4).toString('latin1')).toBe('RIFF');
  expect(bytes.subarray(8, 12).toString('latin1')).toBe('WEBP');
  expect(bytes.readUInt32LE(4)).toBe(bytes.length - 8);
  const out: WebpChunk[] = [];
  let at = 12;
  while (at + 8 <= bytes.length) {
    const size = bytes.readUInt32LE(at + 4);
    out.push({ type: bytes.subarray(at, at + 4).toString('latin1'), data: bytes.subarray(at + 8, at + 8 + size) });
    at += 8 + size + (size & 1);
  }
  expect(at).toBe(bytes.length);
  return out;
}

/** VP8X's flags and canvas size (width - 1 and height - 1 in 24 bits each). */
export function webpCanvas(chunks: readonly WebpChunk[]): { flags: number; width: number; height: number } {
  const vp8x = chunks[0];
  expect(vp8x?.type).toBe('VP8X');
  const d = vp8x?.data ?? Buffer.alloc(10);
  return { flags: d[0] ?? 0, width: d.readUIntLE(4, 3) + 1, height: d.readUIntLE(7, 3) + 1 };
}

/** The size in the frame's own header: a lossy key frame's 14-bit sides, or a lossless one's sides - 1. */
export function webpFrameSize(chunks: readonly WebpChunk[]): { width: number; height: number } | null {
  for (const { type, data } of chunks) {
    if (type === 'VP8 ' && data[3] === 0x9d && data[4] === 0x01 && data[5] === 0x2a) {
      return { width: data.readUInt16LE(6) & 0x3fff, height: data.readUInt16LE(8) & 0x3fff };
    }
    if (type === 'VP8L' && data[0] === 0x2f) {
      const bits = data.readUInt32LE(1);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
  }
  return null;
}

/** Whether the browser under test writes WebP files itself (Playwright's WebKit does not). */
export async function writesWebp(page: Page): Promise<boolean> {
  return page.evaluate(async () => {
    const canvas = new OffscreenCanvas(1, 1);
    // A canvas with no context cannot be encoded at all.
    canvas.getContext('2d')?.fillRect(0, 0, 1, 1);
    const blob = await canvas.convertToBlob({ type: 'image/webp' });
    return blob.type === 'image/webp';
  });
}

/**
 * For `page.addInitScript`, before the app loads: the page's canvases
 * answer a request for WebP with a PNG, as a browser that cannot write
 * WebP does.
 */
export function noWebpEncoder(): void {
  const convert = OffscreenCanvas.prototype.convertToBlob;
  OffscreenCanvas.prototype.convertToBlob = function (options?: ImageEncodeOptions) {
    return convert.call(this, options?.type === 'image/webp' ? { ...options, type: 'image/png' } : options);
  };
  const toBlob = HTMLCanvasElement.prototype.toBlob;
  HTMLCanvasElement.prototype.toBlob = function (callback: BlobCallback, type?: string, quality?: number) {
    toBlob.call(this, callback, type === 'image/webp' ? 'image/png' : type, quality);
  };
}

/** The mean and largest difference, 0..255 a channel, between two files as the browser decodes them (in the test page). */
export async function compareDecoded(page: Page, a: Buffer, b: Buffer): Promise<{ width: number; height: number; mean: number; max: number }> {
  return page.evaluate(
    async ([one, two]) => {
      const decode = async (base64: string) => {
        const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes]));
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('no 2d context');
        ctx.drawImage(bitmap, 0, 0);
        return { width: bitmap.width, height: bitmap.height, data: ctx.getImageData(0, 0, bitmap.width, bitmap.height).data };
      };
      const x = await decode(one);
      const y = await decode(two);
      if (x.width !== y.width || x.height !== y.height) return { width: x.width, height: x.height, mean: 255, max: 255 };
      let sum = 0;
      let max = 0;
      let n = 0;
      for (let i = 0; i < x.data.length; i += 4) {
        for (let c = 0; c < 3; c++) {
          const d = Math.abs((x.data[i + c] ?? 0) - (y.data[i + c] ?? 0));
          sum += d;
          max = Math.max(max, d);
          n++;
        }
      }
      return { width: x.width, height: x.height, mean: sum / n, max };
    },
    [a.toString('base64'), b.toString('base64')] as const,
  );
}
