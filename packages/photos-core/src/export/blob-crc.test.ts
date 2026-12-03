import { describe, expect, it } from 'vitest';
import { blobCrc, blobCrcHere } from './blob-crc';
import { crc32 } from './crc32';

describe('blobCrc', () => {
  it('is the CRC-32 of the whole Blob, across chunk boundaries, and here where no worker can be made', async () => {
    const bytes = new Uint8Array(3 * 1024 * 1024 + 17);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31 + (i >> 9)) & 0xff;
    const blob = new Blob([bytes]);
    expect(await blobCrcHere(blob)).toBe(crc32(bytes));
    // Node has no Worker: the large Blob's CRC is worked out on this thread.
    expect(await blobCrc(blob)).toBe(crc32(bytes));
    expect(await blobCrc(new Blob([]))).toBe(0);
    expect(await blobCrc(new Blob([new TextEncoder().encode('123456789')]))).toBe(0xcbf43926);
  });
});
