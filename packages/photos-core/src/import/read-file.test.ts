import { describe, expect, it } from 'vitest';
import { sha256Hex } from '../storage/content-hash';
import { sha256OfBlob, sha256OfBlobHere } from './hash';
import { ByteBudget, readFile } from './pipeline';
import { Sha256 } from '../storage/sha256';
import { buildJpeg, buildTiff } from './test-support/builders';

function noise(length: number, seed = 7): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(length);
  let x = seed;
  for (let i = 0; i < length; i++) {
    x = (x * 1103515245 + 12345) >>> 0;
    out[i] = x >>> 24;
  }
  return out;
}

describe('the incremental SHA-256', () => {
  it('gives the known digests', () => {
    expect(new Sha256().hex()).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(new Sha256().update(new TextEncoder().encode('abc')).hex()).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it("matches WebCrypto at every block boundary, however the input is cut", async () => {
    for (const length of [1, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 129, 1000, 70_001]) {
      const data = noise(length, length);
      const expected = await sha256Hex(data);
      expect(new Sha256().update(data).hex()).toBe(expected);
      const pieces = new Sha256();
      for (let at = 0, step = 1; at < length; at += step, step = (step * 7 + 3) % 97 || 1) pieces.update(data.subarray(at, at + step));
      expect(pieces.hex()).toBe(expected);
    }
  });

  it('streams a Blob to the same digest, here and where no worker can be made', async () => {
    const data = noise(3 * 1024 * 1024 + 17);
    const expected = await sha256Hex(data);
    expect(await sha256OfBlobHere(new Blob([data]))).toBe(expected);
    expect(await sha256OfBlob(new Blob([data]))).toBe(expected);
  });
});

describe('readFile', () => {
  const small = { wholeReadMax: 1024, headBytes: 4096 };

  it('reads a large file from its start and streams its hash, with the preview a slice of the file', async () => {
    const jpeg = buildJpeg({ width: 640, height: 480 });
    const bytes = new Uint8Array(20_000);
    bytes.set(jpeg);
    bytes.set(noise(20_000 - jpeg.length), jpeg.length);
    const file = new Blob([bytes]);
    const read = await readFile(file, new ByteBudget(4096), small);
    expect(read.sha).toBe(await sha256Hex(bytes));
    expect(read.byteSize).toBe(20_000);
    expect(read.inspected?.metadata).toMatchObject({ format: 'jpeg', width: 640, height: 480 });
    expect(read.inspected?.preview?.blob.size).toBe(20_000);
  });

  it('reads the whole file when its start is not enough (a DNG whose directory follows its pixels)', async () => {
    const built = buildTiff({ entries: [{ tag: 0xc612, type: 1, values: [1, 4, 0, 0] }] });
    const ifd = built.subarray(8);
    const at = 10_000;
    const bytes = new Uint8Array(at + ifd.length);
    bytes.set(built.subarray(0, 8));
    new DataView(bytes.buffer).setUint32(4, at, true);
    bytes.set(ifd, at);
    const head = await readFile(new Blob([bytes.subarray(0, 4096)]), undefined);
    expect(head.inspected).toBeNull();
    const read = await readFile(new Blob([bytes]), new ByteBudget(4096), small);
    expect(read.inspected?.metadata.format).toBe('dng');
    expect(read.sha).toBe(await sha256Hex(bytes));
  });
});
