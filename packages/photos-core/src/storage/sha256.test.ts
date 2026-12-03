import { describe, expect, it } from 'vitest';
import { sha256Hex } from './content-hash';
import { Sha256 } from './sha256';

function bytes(length: number, seed: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(length);
  let x = seed;
  for (let i = 0; i < length; i++) {
    x = (x * 1103515245 + 12345) >>> 0;
    out[i] = x >>> 24;
  }
  return out;
}

describe('Sha256', () => {
  it('matches the FIPS 180-4 examples', () => {
    const text = (value: string): Uint8Array => new TextEncoder().encode(value);
    expect(new Sha256().hex()).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(new Sha256().update(text('abc')).hex()).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(new Sha256().update(text('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).hex()).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    );
  });

  it('matches WebCrypto whatever the lengths and however the input is split', async () => {
    for (const length of [1, 55, 56, 63, 64, 65, 119, 120, 1000, 100_003]) {
      const data = bytes(length, length);
      const expected = await sha256Hex(new Blob([data]));
      const hash = new Sha256();
      for (let offset = 0, step = 1; offset < length; offset += step, step = (step * 7) % 97 + 1) {
        hash.update(data.subarray(offset, Math.min(length, offset + step)));
      }
      expect(hash.hex()).toBe(expected);
      expect(new Sha256().update(data).hex()).toBe(expected);
    }
  });
});
