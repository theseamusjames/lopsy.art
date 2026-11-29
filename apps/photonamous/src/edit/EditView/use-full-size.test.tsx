// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DevelopEngine } from '../../engine/develop-engine';
import { FULL_SIZE_DELAY_MS, useFullSize } from './use-full-size';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** An engine that counts what the hook asks of it. */
function fakeEngine() {
  const calls = { opened: 0, cancelled: 0 };
  const engine = {
    openFullResolution: () => {
      calls.opened += 1;
    },
    cancelFullResolution: () => {
      calls.cancelled += 1;
    },
  } as unknown as DevelopEngine;
  return { engine, calls };
}

/** A `matchMedia` whose answer the test changes: whether the window is phone-sized. */
function fakeMatchMedia(initial: boolean) {
  let matches = initial;
  const listeners = new Set<() => void>();
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return matches;
    },
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  }));
  return (next: boolean) => {
    matches = next;
    for (const listener of [...listeners]) listener();
  };
}

interface Props {
  readonly engine: DevelopEngine | null;
  readonly isReady: boolean;
  readonly photo: string;
}

function Probe({ engine, isReady, photo }: Props) {
  useFullSize(engine, isReady, photo);
  return null;
}

let root: Root;
const render = (props: Props) => act(() => root.render(<Probe {...props} />));

beforeEach(() => {
  vi.useFakeTimers();
  root = createRoot(document.createElement('div'));
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('useFullSize', () => {
  it('asks for the full size once the photo has been ready for the delay, and not before', () => {
    fakeMatchMedia(false);
    const { engine, calls } = fakeEngine();
    render({ engine, isReady: false, photo: 'a' });
    vi.advanceTimersByTime(FULL_SIZE_DELAY_MS * 3);
    expect(calls.opened).toBe(0);

    render({ engine, isReady: true, photo: 'a' });
    vi.advanceTimersByTime(FULL_SIZE_DELAY_MS - 1);
    expect(calls.opened).toBe(0);
    vi.advanceTimersByTime(1);
    expect(calls.opened).toBe(1);
    // Once: nothing more is asked for while the photo stays.
    vi.advanceTimersByTime(FULL_SIZE_DELAY_MS * 3);
    render({ engine, isReady: true, photo: 'a' });
    vi.advanceTimersByTime(FULL_SIZE_DELAY_MS * 3);
    expect(calls.opened).toBe(1);
    expect(calls.cancelled).toBe(0);
  });

  it('asks for nothing for a photo left before the delay is over, and ends whatever was loading', () => {
    fakeMatchMedia(false);
    const { engine, calls } = fakeEngine();
    render({ engine, isReady: true, photo: 'a' });
    vi.advanceTimersByTime(FULL_SIZE_DELAY_MS - 1);
    // The next photo: loading at first, as the Edit view's status is from its first render.
    render({ engine, isReady: false, photo: 'b' });
    expect(calls.cancelled).toBe(1);
    vi.advanceTimersByTime(FULL_SIZE_DELAY_MS * 3);
    expect(calls.opened).toBe(0);

    // The photo that stays gets its own, counted from when it is ready.
    render({ engine, isReady: true, photo: 'b' });
    vi.advanceTimersByTime(FULL_SIZE_DELAY_MS);
    expect(calls.opened).toBe(1);
    expect(calls.cancelled).toBe(1);
  });

  it('ends a load under way when the photo is left, and when the Edit view goes', () => {
    fakeMatchMedia(false);
    const { engine, calls } = fakeEngine();
    render({ engine, isReady: true, photo: 'a' });
    vi.advanceTimersByTime(FULL_SIZE_DELAY_MS);
    expect(calls.opened).toBe(1);
    render({ engine, isReady: false, photo: 'b' });
    expect(calls.cancelled).toBe(1);
    act(() => root.unmount());
    expect(calls.cancelled).toBe(2);
    root = createRoot(document.createElement('div'));
  });

  it('asks for nothing in a phone-sized window, until the window is wider', () => {
    const setMobile = fakeMatchMedia(true);
    const { engine, calls } = fakeEngine();
    render({ engine, isReady: true, photo: 'a' });
    vi.advanceTimersByTime(FULL_SIZE_DELAY_MS * 3);
    expect(calls.opened).toBe(0);

    act(() => setMobile(false));
    vi.advanceTimersByTime(FULL_SIZE_DELAY_MS);
    expect(calls.opened).toBe(1);
    // Narrow again: what is loading, or loaded, is left alone.
    act(() => setMobile(true));
    expect(calls.cancelled).toBe(0);
  });
});
