import { describe, expect, it } from 'vitest';
import { abortedError } from '../storage/signals';
import { SharedDownloads } from './shared-downloads';

/** A download that ends with 'aborted' only when its signal fires, else when `finish` is called. */
function controllable(): { download: (signal: AbortSignal) => Promise<Blob>; finish: (text: string) => void; started: () => number } {
  let started = 0;
  const finishers: ((text: string) => void)[] = [];
  return {
    download: (signal) =>
      new Promise<Blob>((resolve, reject) => {
        started += 1;
        finishers.push((text) => resolve(new Blob([text])));
        signal.addEventListener('abort', () => reject(abortedError()), { once: true });
      }),
    finish: (text) => finishers.shift()?.(text),
    started: () => started,
  };
}

describe('SharedDownloads', () => {
  it('starts afresh for a caller who arrives just after the last caller gave up', async () => {
    const downloads = new SharedDownloads();
    const source = controllable();
    const controller = new AbortController();
    const first = downloads.run('k', source.download, { signal: controller.signal });
    await Promise.resolve();
    controller.abort();
    const second = downloads.run('k', source.download);
    await expect(first).rejects.toMatchObject({ code: 'aborted' });
    await Promise.resolve();
    expect(source.started()).toBe(2);
    source.finish('ignored');
    source.finish('bytes');
    expect(await (await second).text()).toBe('bytes');
  });

  it('shares one download while any caller still waits', async () => {
    const downloads = new SharedDownloads();
    const source = controllable();
    const controller = new AbortController();
    const first = downloads.run('k', source.download, { signal: controller.signal });
    const second = downloads.run('k', source.download);
    controller.abort();
    await expect(first).rejects.toMatchObject({ code: 'aborted' });
    await Promise.resolve();
    source.finish('bytes');
    expect(await (await second).text()).toBe('bytes');
    expect(source.started()).toBe(1);
  });
});
