/**
 * Originals on this device (spec 6.7), keyed by SHA-256: read from the
 * cache, else downloaded from storage, verified against the checksum the
 * library recorded, and cached. Concurrent reads of one original share a
 * download. The cache is a convenience: when it fails (a full device, a
 * browser without writable files) the read still returns the bytes.
 */

import { StorageError } from '../storage/errors';
import { Sha256 } from '../storage/sha256';
import type { FileId, StorageAdapter } from '../storage/types';
import { bestEffort, type BlobCache } from './blob-cache';
import { SharedDownloads, type ReadProgress, type SharedReadOptions } from './shared-downloads';

const GB = 1_000_000_000;
/** One ranged read of a download: what a dropped connection costs, and what is held in memory at once. */
export const DOWNLOAD_CHUNK_BYTES = 8 * 1024 * 1024;
export const ORIGINALS_MAX_BUDGET = 20 * GB;
export const ORIGINALS_QUOTA_SHARE = 0.3;

export interface OriginalRef {
  readonly fileId: FileId;
  /** Lower-case hex SHA-256 of the original's bytes. */
  readonly sha256: string;
  readonly byteSize: number;
}

/** min(20 GB, 30 % of the origin's quota); 20 GB when the quota is unknown. */
export async function defaultOriginalsBudget(
  estimate: (() => Promise<{ quota?: number }>) | null = typeof navigator !== 'undefined' && navigator.storage
    ? () => navigator.storage.estimate()
    : null,
): Promise<number> {
  if (!estimate) return ORIGINALS_MAX_BUDGET;
  try {
    const { quota } = await estimate();
    return quota === undefined ? ORIGINALS_MAX_BUDGET : Math.min(ORIGINALS_MAX_BUDGET, Math.floor(quota * ORIGINALS_QUOTA_SHARE));
  } catch {
    return ORIGINALS_MAX_BUDGET;
  }
}

export class OriginalsCache {
  private readonly downloads = new SharedDownloads();

  constructor(
    readonly cache: BlobCache,
    /** Bytes per ranged read; tests make it small. */
    private readonly chunkBytes = DOWNLOAD_CHUNK_BYTES,
  ) {}

  /**
   * The original's bytes, from the cache or else downloaded. A download
   * goes by ranges of DOWNLOAD_CHUNK_BYTES into part files in the cache and
   * is hashed as it arrives, so a dropped connection costs one range, a
   * later read continues from the parts already held, and no whole copy
   * sits in memory. When the device cannot hold the parts (it is full),
   * the rest stays in memory and the original still opens.
   */
  async readOriginal(adapter: StorageAdapter, asset: OriginalRef, options: SharedReadOptions = {}): Promise<Blob> {
    const key = asset.sha256.toLowerCase();
    const cached = await bestEffort('read the device cache', () => this.cache.get(key), null);
    if (cached && cached.size === asset.byteSize) {
      options.onProgress?.(cached.size, cached.size);
      return cached;
    }
    return this.downloads.run(key, (signal, onProgress) => this.download(adapter, asset, key, signal, onProgress), options);
  }

  private async download(adapter: StorageAdapter, asset: OriginalRef, key: string, signal: AbortSignal, onProgress: ReadProgress): Promise<Blob> {
    const total = asset.byteSize;
    const partial = await bestEffort('keep a download on the device', () => this.cache.partial(key), null);
    let held = partial ? await bestEffort('read a download kept on the device', () => partial.parts(), []) : [];
    let offset = held.reduce((sum, part) => sum + part.size, 0);
    if (offset > total && partial) {
      await partial.discard().catch(() => undefined);
      held = [];
      offset = 0;
    }
    const hash = new Sha256();
    for (const part of held) hash.update(new Uint8Array(await part.arrayBuffer()));
    // Ranges the device could not keep, in order after the parts it holds.
    const inMemory: Blob[] = [];
    let keeping = partial !== null;
    onProgress(offset, total);
    while (offset < total) {
      const end = Math.min(offset + this.chunkBytes, total);
      const start = offset;
      const chunk = await adapter.readContent(asset.fileId, {
        range: { start, end },
        signal,
        onProgress: (received) => onProgress(start + Math.min(received, end - start), total),
      });
      // The recorded size is synced data: a file shorter or longer than it is not this original.
      if (chunk.size === 0) throw new StorageError('invalid', `The original ${asset.fileId} is smaller than its recorded size`);
      if (chunk.size > end - start) throw new StorageError('invalid', `The original ${asset.fileId} sent more than was asked for`);
      hash.update(new Uint8Array(await chunk.arrayBuffer()));
      if (keeping && partial) {
        try {
          await partial.append(chunk);
        } catch (error) {
          console.warn('Could not keep a download on the device; holding the rest in memory', error);
          keeping = false;
          inMemory.push(chunk);
        }
      } else {
        inMemory.push(chunk);
      }
      offset += chunk.size;
      onProgress(offset, total);
    }
    if (hash.hex() !== key) {
      await partial?.discard().catch(() => undefined);
      throw new StorageError('invalid', `The original ${asset.fileId} does not match its recorded checksum`);
    }
    if (partial && keeping) {
      try {
        return await partial.commit();
      } catch (error) {
        console.warn('Could not keep an original on the device', error);
      }
    }
    // Parts on the device stay for the next read to commit; the Blob reads from them.
    const blob = new Blob([...(partial ? await partial.parts() : []), ...inMemory]);
    if (blob.size !== total) throw new StorageError('unknown', `The download of ${asset.fileId} was not kept whole`);
    return blob;
  }

  /** Keeps an original from eviction, e.g. while it is open in the editor. */
  pin(sha256: string): void {
    this.cache.pin(sha256.toLowerCase());
  }

  unpin(sha256: string): void {
    this.cache.unpin(sha256.toLowerCase());
  }
}
