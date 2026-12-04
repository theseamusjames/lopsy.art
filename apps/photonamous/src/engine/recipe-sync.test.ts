import { afterEach, describe, expect, it, vi } from 'vitest';
import { EngineRefusals, quietly } from './recipe-sync';

afterEach(() => vi.restoreAllMocks());

describe('EngineRefusals', () => {
  function setup() {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let traps = 0;
    const refusals = new EngineRefusals(() => {
      traps += 1;
    });
    const told: string[] = [];
    refusals.onRefused((what) => told.push(what));
    return { refusals, told, traps: () => traps };
  }

  it('answers true for a call that returned', () => {
    const { refusals, told } = setup();
    let calls = 0;
    expect(refusals.send('masks', () => (calls += 1))).toBe(true);
    expect(calls).toBe(1);
    expect(told).toEqual([]);
  });

  it('tells a refusal once until the engine takes it again, then again', () => {
    const { refusals, told } = setup();
    const refuse = () => {
      throw new Error('no');
    };
    expect(refusals.send('masks', refuse)).toBe(false);
    expect(refusals.send('masks', refuse)).toBe(false);
    expect(told).toEqual(['masks']);
    refusals.send('masks', () => undefined);
    refusals.send('masks', refuse);
    expect(told).toEqual(['masks', 'masks']);
  });

  it('takes a trap for a lost engine, not a refusal', () => {
    const { refusals, told, traps } = setup();
    expect(
      refusals.send('masks', () => {
        throw new WebAssembly.RuntimeError('unreachable');
      }),
    ).toBe(false);
    expect(traps()).toBe(1);
    expect(told).toEqual([]);
  });

  it('tells no listener that stopped, or any once disposed', () => {
    const { refusals, told } = setup();
    const later: string[] = [];
    const stop = refusals.onRefused((what) => later.push(what));
    stop();
    refusals.dispose();
    refusals.send('masks', () => {
      throw new Error('no');
    });
    expect(later).toEqual([]);
    expect(told).toEqual([]);
  });
});

describe('quietly', () => {
  it('swallows what the call throws', () => {
    expect(() =>
      quietly(() => {
        throw new Error('no');
      }),
    ).not.toThrow();
  });
});
