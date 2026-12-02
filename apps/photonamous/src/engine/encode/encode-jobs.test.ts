import { describe, expect, it, vi } from 'vitest';
import { runEncodeJob, type EncodeGlue } from './encode-jobs';

/** Encoders that answer with their own name's length and their last argument, and record their calls. */
function glue() {
  const calls: { name: string; args: unknown[] }[] = [];
  const file =
    (name: string) =>
    (...args: unknown[]): Uint8Array => {
      calls.push({ name, args });
      return Uint8Array.of(name.length, Number(args.at(-1)));
    };
  const wasm = {
    encodeTiff16: file('encodeTiff16'),
    encodeTiff16To: file('encodeTiff16To'),
    encodePng16: file('encodePng16'),
    encodePng16To: file('encodePng16To'),
    encodePqPng: file('encodePqPng'),
    computeGainMap: vi.fn(),
  } as unknown as EncodeGlue;
  return { wasm, calls };
}

const pixels = new Uint16Array(4 * 2 * 4);

describe('runEncodeJob', () => {
  it('encodes pixels in the file’s own space as they are', () => {
    const { wasm, calls } = glue();
    expect(runEncodeJob(wasm, { kind: 'tiff16', pixels, width: 4, height: 2, colorSpace: 1 })).toEqual({ kind: 'file', bytes: Uint8Array.of(12, 1) });
    expect(runEncodeJob(wasm, { kind: 'png16', pixels, width: 4, height: 2, colorSpace: 2, pixelSpace: 2 })).toEqual({ kind: 'file', bytes: Uint8Array.of(11, 2) });
    expect(calls).toEqual([
      { name: 'encodeTiff16', args: [pixels, 4, 2, 1] },
      { name: 'encodePng16', args: [pixels, 4, 2, 2] },
    ]);
  });

  it('has the encoder convert pixels that are in another space than the file’s', () => {
    const { wasm, calls } = glue();
    runEncodeJob(wasm, { kind: 'tiff16', pixels, width: 4, height: 2, colorSpace: 1, pixelSpace: 0 });
    runEncodeJob(wasm, { kind: 'png16', pixels, width: 4, height: 2, colorSpace: 2, pixelSpace: 0 });
    // The pixels' space, then the file's.
    expect(calls).toEqual([
      { name: 'encodeTiff16To', args: [pixels, 4, 2, 0, 1] },
      { name: 'encodePng16To', args: [pixels, 4, 2, 0, 2] },
    ]);
  });
});
