import { describe, expect, it } from 'vitest';
import { compareReads, isReadDropped, readDistance, ReadQueue } from './read-queue';

/** A read the test finishes by hand, and a note of the order reads started in. */
function reads() {
  const started: string[] = [];
  const finish = new Map<string, (value: string) => void>();
  const fail = new Map<string, (error: unknown) => void>();
  const run = (key: string) => () => {
    started.push(key);
    return new Promise<string>((resolve, reject) => {
      finish.set(key, resolve);
      fail.set(key, reject);
    });
  };
  return {
    started,
    run,
    finish: (key: string) => finish.get(key)?.(`${key}!`),
    fail: (key: string, error: unknown) => fail.get(key)?.(error),
  };
}

/** Lets the queue's microtasks and the promises behind them run. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

describe('readDistance', () => {
  it('is 0 in view and counts places to the nearer edge outside it', () => {
    const view = { first: 10, last: 19 };
    expect(readDistance(10, view)).toBe(0);
    expect(readDistance(19, view)).toBe(0);
    expect(readDistance(7, view)).toBe(3);
    expect(readDistance(24, view)).toBe(5);
  });

  it('puts a reader outside the list ahead of everything, and treats every place alike with no view', () => {
    expect(readDistance(null, { first: 0, last: 3 })).toBe(-1);
    expect(readDistance(500, null)).toBe(0);
  });
});

describe('compareReads', () => {
  const view = { first: 10, last: 19 };

  it('runs the nearer one first', () => {
    expect(compareReads(12, 25, view, true)).toBeLessThan(0);
    expect(compareReads(30, 21, view, true)).toBeGreaterThan(0);
  });

  it('keeps reading order within the view', () => {
    expect(compareReads(11, 15, view, true)).toBeLessThan(0);
  });

  it('prefers, of two as near, the one the view is moving towards', () => {
    expect(compareReads(8, 21, view, true)).toBeGreaterThan(0);
    expect(compareReads(8, 21, view, false)).toBeLessThan(0);
  });
});

describe('ReadQueue', () => {
  it('runs no more than its limit at once and starts the next as one ends', async () => {
    const r = reads();
    const queue = new ReadQueue<string>(2);
    const all = ['a', 'b', 'c', 'd'].map((key, i) => queue.request(key, r.run(key), i));
    await settle();
    expect(r.started).toEqual(['a', 'b']);
    expect(queue.running).toBe(2);
    expect(queue.waiting).toBe(2);

    r.finish('a');
    await expect(all[0]?.promise).resolves.toBe('a!');
    expect(r.started).toEqual(['a', 'b', 'c']);
    expect(queue.running).toBe(2);
  });

  it('starts what is in view first, however the requests arrived', async () => {
    const r = reads();
    const queue = new ReadQueue<string>(2);
    queue.setView({ first: 4, last: 5 });
    for (const place of [0, 1, 2, 3, 4, 5, 6, 7]) queue.request(`p${place}`, r.run(`p${place}`), place);
    await settle();
    expect(r.started).toEqual(['p4', 'p5']);
  });

  it('judges nearness when a place frees up, by the view as it is then', async () => {
    const r = reads();
    const queue = new ReadQueue<string>(1);
    queue.setView({ first: 0, last: 1 });
    for (const place of [0, 1, 2, 3, 40, 41]) queue.request(`p${place}`, r.run(`p${place}`), place);
    await settle();
    expect(r.started).toEqual(['p0']);

    // The view jumps to the end before the first read is back.
    queue.setView({ first: 40, last: 41 });
    r.finish('p0');
    await settle();
    r.finish('p40');
    await settle();
    r.finish('p41');
    await settle();
    expect(r.started).toEqual(['p0', 'p40', 'p41', 'p3']);
  });

  it('reads ahead of a view that is moving before it reads behind', async () => {
    const r = reads();
    const queue = new ReadQueue<string>(1);
    queue.setView({ first: 10, last: 11 });
    queue.request('busy', r.run('busy'), 10);
    await settle();
    queue.request('above', r.run('above'), 9);
    queue.request('below', r.run('below'), 12);
    r.finish('busy');
    await settle();
    expect(r.started).toEqual(['busy', 'below']);

    // Moving back towards the start, the one above is ahead.
    const back = new ReadQueue<string>(1);
    back.setView({ first: 12, last: 13 });
    back.setView({ first: 10, last: 11 });
    back.request('busy2', r.run('busy2'), 10);
    await settle();
    back.request('below2', r.run('below2'), 12);
    back.request('above2', r.run('above2'), 9);
    r.finish('busy2');
    await settle();
    expect(r.started.slice(2)).toEqual(['busy2', 'above2']);
  });

  it('puts a reader outside the list ahead of the list', async () => {
    const r = reads();
    const queue = new ReadQueue<string>(1);
    queue.setView({ first: 0, last: 3 });
    queue.request('busy', r.run('busy'), 0);
    await settle();
    queue.request('tile', r.run('tile'), 1);
    queue.request('large', r.run('large'));
    r.finish('busy');
    await settle();
    expect(r.started).toEqual(['busy', 'large']);
  });

  it('drops a waiting read nobody wants and never starts it', async () => {
    const r = reads();
    const queue = new ReadQueue<string>(1);
    queue.request('a', r.run('a'), 0);
    const b = queue.request('b', r.run('b'), 1);
    queue.request('c', r.run('c'), 2);
    await settle();
    b.release();
    b.release();
    const dropped = await b.promise.catch((error: unknown) => error);
    expect(isReadDropped(dropped)).toBe(true);
    expect(queue.waiting).toBe(1);

    r.finish('a');
    await settle();
    expect(r.started).toEqual(['a', 'c']);
  });

  it('lets a read that has started finish after its reader has gone', async () => {
    const r = reads();
    const queue = new ReadQueue<string>(1);
    const a = queue.request('a', r.run('a'), 0);
    await settle();
    a.release();
    r.finish('a');
    await expect(a.promise).resolves.toBe('a!');
    expect(queue.running).toBe(0);
  });

  it('shares one read between readers of a key, and keeps it while one of them still waits', async () => {
    const r = reads();
    const queue = new ReadQueue<string>(1);
    queue.request('busy', r.run('busy'), 0);
    const first = queue.request('a', r.run('a'), 50);
    const second = queue.request('a', r.run('never'), 51);
    await settle();
    first.release();
    expect(queue.waiting).toBe(1);

    r.finish('busy');
    await settle();
    r.finish('a');
    await expect(second.promise).resolves.toBe('a!');
    expect(r.started).toEqual(['busy', 'a']);
  });

  it('places a shared read by its nearest reader', async () => {
    const r = reads();
    const queue = new ReadQueue<string>(1);
    queue.setView({ first: 0, last: 1 });
    queue.request('busy', r.run('busy'), 0);
    await settle();
    queue.request('near', r.run('near'), 5);
    queue.request('shared', r.run('shared'), 90);
    queue.request('shared', r.run('shared'), 1);
    r.finish('busy');
    await settle();
    expect(r.started).toEqual(['busy', 'shared']);
  });

  it('judges each list by its own view, and of two lists runs the reader nearer its view first', async () => {
    const r = reads();
    const queue = new ReadQueue<string>(1);
    // The grid looks at its first rows; a strip over it looks at its places 500 to 510.
    queue.setView({ first: 0, last: 9 });
    queue.setView({ first: 500, last: 510 }, 'strip');
    queue.request('busy', r.run('busy'), 0);
    await settle();
    queue.request('grid far', r.run('grid far'), 40);
    queue.request('strip near', r.run('strip near'), 512, 'strip');
    queue.request('strip in view', r.run('strip in view'), 505, 'strip');
    queue.request('strip far', r.run('strip far'), 900, 'strip');
    queue.request('grid in view', r.run('grid in view'), 9);
    for (let i = 0; i < 5; i++) {
      r.finish(r.started[r.started.length - 1] ?? '');
      await settle();
    }
    // Both in view: asked for first, read first. Then two places from the strip's view, then 31 from the grid's.
    expect(r.started).toEqual(['busy', 'strip in view', 'grid in view', 'strip near', 'grid far', 'strip far']);
  });

  it('forgets a strip’s view when it says it has none, and leaves the grid’s', async () => {
    const r = reads();
    const queue = new ReadQueue<string>(1);
    queue.setView({ first: 0, last: 1 });
    queue.setView({ first: 100, last: 101 }, 'strip');
    queue.setView(null, 'strip');
    queue.request('busy', r.run('busy'), 0);
    await settle();
    // With no view, every place in the strip is as near as any other: in view, as it were.
    queue.request('grid near', r.run('grid near'), 3);
    queue.request('strip', r.run('strip'), 7, 'strip');
    r.finish('busy');
    await settle();
    expect(r.started).toEqual(['busy', 'strip']);
  });

  it('passes a failure to its readers and goes on to the next read', async () => {
    const r = reads();
    const queue = new ReadQueue<string>(1);
    const a = queue.request('a', r.run('a'), 0);
    queue.request('b', r.run('b'), 1);
    await settle();
    r.fail('a', new Error('no such file'));
    await expect(a.promise).rejects.toThrow('no such file');
    expect(r.started).toEqual(['a', 'b']);

    // A key that failed is read afresh when asked for again.
    r.finish('b');
    await settle();
    queue.request('a', r.run('a again'), 0);
    await settle();
    expect(r.started).toEqual(['a', 'b', 'a again']);
  });

  it('turns a read that throws at once into a failure', async () => {
    const queue = new ReadQueue<string>(1);
    const a = queue.request('a', () => {
      throw new Error('broke');
    });
    await expect(a.promise).rejects.toThrow('broke');
    expect(queue.running).toBe(0);
  });

  it('clear drops what waits and forgets what runs', async () => {
    const r = reads();
    const queue = new ReadQueue<string>(1);
    const a = queue.request('a', r.run('a'), 0);
    const b = queue.request('b', r.run('b'), 1);
    await settle();
    queue.clear();
    expect(isReadDropped(await b.promise.catch((error: unknown) => error))).toBe(true);
    expect(queue.waiting).toBe(0);

    // The same key asked for again is a new read, behind the one still running.
    const again = queue.request('a', r.run('a2'), 0);
    r.finish('a');
    await expect(a.promise).resolves.toBe('a!');
    await settle();
    expect(r.started).toEqual(['a', 'a2']);
    r.finish('a2');
    await expect(again.promise).resolves.toBe('a2!');
  });

  it('refuses a limit below one', () => {
    expect(() => new ReadQueue<string>(0)).toThrow();
  });
});
