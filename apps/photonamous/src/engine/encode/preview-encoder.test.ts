import { describe, expect, it } from 'vitest';
import { createPreviewEncoder, type EncodableCanvas, type PreviewEncodeReply, type PreviewEncodeRequest, type PreviewEncodeWorker } from './preview-encoder';

/** A worker the test answers for. */
function fakeWorker() {
  const sent: { message: PreviewEncodeRequest; transfer: Transferable[] }[] = [];
  let ended = 0;
  const worker: PreviewEncodeWorker & { reply(reply: PreviewEncodeReply): void; crash(message: string): void } = {
    onmessage: null,
    onerror: null,
    postMessage(message, transfer) {
      sent.push({ message, transfer });
    },
    terminate() {
      ended += 1;
    },
    reply(reply) {
      worker.onmessage?.({ data: reply } as MessageEvent<PreviewEncodeReply>);
    },
    crash(message) {
      worker.onerror?.({ message, preventDefault: () => undefined } as ErrorEvent);
    },
  };
  return { worker, sent, ended: () => ended };
}

/** A canvas whose bitmap or page encode the test can see. */
function canvas(name: string) {
  const bitmap = { name, close: () => undefined } as unknown as ImageBitmap;
  const made = { transferred: 0, encodedOnPage: 0 };
  const c: EncodableCanvas = {
    transferToImageBitmap() {
      made.transferred += 1;
      return bitmap;
    },
    convertToBlob() {
      made.encodedOnPage += 1;
      return Promise.resolve(new Blob([`page:${name}`]));
    },
  };
  return { c, bitmap, made };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the preview encoder', () => {
  it('hands each canvas to the worker as a transferred bitmap, and answers each encode with its own reply', async () => {
    const { worker, sent } = fakeWorker();
    const encoder = createPreviewEncoder({ spawn: () => worker, idleMs: 60_000 });
    const thumb = canvas('thumb');
    const screen = canvas('screen');
    const a = encoder.encode(thumb.c, { type: 'image/jpeg', quality: 0.85, colorSpace: 'srgb' });
    const b = encoder.encode(screen.c, { type: 'image/jpeg', quality: 0.85, colorSpace: 'srgb' });
    expect(sent.map((s) => s.message.bitmap)).toEqual([thumb.bitmap, screen.bitmap]);
    expect(sent[0]?.transfer).toEqual([thumb.bitmap]);
    expect(sent[0]?.message).toMatchObject({ type: 'image/jpeg', quality: 0.85, colorSpace: 'srgb' });
    // Answered out of order: each goes to its own encode.
    worker.reply({ id: sent[1]?.message.id ?? 0, blob: new Blob(['s']) });
    worker.reply({ id: sent[0]?.message.id ?? 0, blob: new Blob(['t']) });
    expect(await (await a).text()).toBe('t');
    expect(await (await b).text()).toBe('s');
    expect(thumb.made.encodedOnPage + screen.made.encodedOnPage).toBe(0);
    expect(encoder.counts).toEqual({ worker: 2, page: 0 });
  });

  it("rejects with the worker's message when its encode fails", async () => {
    const { worker, sent } = fakeWorker();
    const encoder = createPreviewEncoder({ spawn: () => worker });
    const encoding = encoder.encode(canvas('a').c, { type: 'image/jpeg', colorSpace: 'srgb' });
    worker.reply({ id: sent[0]?.message.id ?? 0, error: 'too large' });
    await expect(encoding).rejects.toThrow('too large');
  });

  it('encodes on the page where no worker can be made', async () => {
    const encoder = createPreviewEncoder({
      spawn: () => {
        throw new Error('no workers here');
      },
    });
    const one = canvas('a');
    expect(await (await encoder.encode(one.c, { type: 'image/jpeg', colorSpace: 'srgb' })).text()).toBe('page:a');
    expect(one.made.transferred).toBe(0);
    expect(encoder.counts).toEqual({ worker: 0, page: 1 });
  });

  it('after a worker fails, fails what it held and encodes on the page from then on', async () => {
    const { worker } = fakeWorker();
    let spawned = 0;
    const encoder = createPreviewEncoder({
      spawn: () => {
        spawned += 1;
        return worker;
      },
    });
    const held = encoder.encode(canvas('a').c, { type: 'image/jpeg', colorSpace: 'srgb' });
    worker.crash('worker died');
    await expect(held).rejects.toThrow('worker died');
    const later = canvas('b');
    expect(await (await encoder.encode(later.c, { type: 'image/jpeg', colorSpace: 'srgb' })).text()).toBe('page:b');
    expect(spawned).toBe(1);
  });

  it('ends the worker when it has had nothing to do for a while, and makes another when asked again', async () => {
    const { worker, sent, ended } = fakeWorker();
    let spawned = 0;
    const encoder = createPreviewEncoder({
      spawn: () => {
        spawned += 1;
        return worker;
      },
      idleMs: 0,
    });
    const a = encoder.encode(canvas('a').c, { type: 'image/jpeg', colorSpace: 'srgb' });
    worker.reply({ id: sent[0]?.message.id ?? 0, blob: new Blob(['a']) });
    await a;
    await tick();
    expect(ended()).toBe(1);
    const b = encoder.encode(canvas('b').c, { type: 'image/jpeg', colorSpace: 'srgb' });
    worker.reply({ id: sent[1]?.message.id ?? 0, blob: new Blob(['b']) });
    await b;
    expect(spawned).toBe(2);
  });
});
