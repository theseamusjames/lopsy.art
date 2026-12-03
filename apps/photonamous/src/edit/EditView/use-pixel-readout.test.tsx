// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePixelReadout, useReadout, type ReadoutStore, type Rgb } from './use-pixel-readout';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let readout: ReturnType<typeof usePixelReadout> | null = null;
let viewRenders = 0;
let shown: Rgb | null = null;
let badgeRenders = 0;

function Badge({ store }: { store: ReadoutStore }) {
  badgeRenders += 1;
  shown = useReadout(store, 'a');
  return null;
}

type Sample = (x: number, y: number) => Promise<Rgb | null | 'busy'>;

function View({ sample }: { sample: Sample }) {
  viewRenders += 1;
  readout = usePixelReadout(sample, 'a');
  return <Badge store={readout.store} />;
}

beforeEach(() => {
  vi.useFakeTimers();
  viewRenders = 0;
  badgeRenders = 0;
  shown = null;
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  vi.useRealTimers();
});

function mount(sample: Sample): void {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(<View sample={sample} />));
}

async function hover(x: number): Promise<void> {
  await act(async () => {
    readout!.onPointerMove(x, 0);
    await vi.advanceTimersByTimeAsync(150);
  });
}

describe('usePixelReadout', () => {
  it('renders the readout alone, and not again for the same colour', async () => {
    mount(() => Promise.resolve([10, 20, 30]));
    expect(viewRenders).toBe(1);
    await hover(5);
    expect(shown).toEqual([10, 20, 30]);
    const after = badgeRenders;
    await hover(6);
    expect(badgeRenders).toBe(after);
    expect(viewRenders).toBe(1);
  });

  it('drops an answer that comes after a gesture paused it', async () => {
    let answer: (rgb: Rgb) => void = () => undefined;
    mount(() => new Promise<Rgb>((resolve) => (answer = resolve)));
    await act(async () => {
      readout!.onPointerMove(5, 0);
      await vi.advanceTimersByTimeAsync(150);
    });
    act(() => readout!.onPointerLeave());
    await act(async () => answer([1, 2, 3]));
    expect(shown).toBeNull();
  });

  it('drops the read a hover armed when a press starts a gesture before it is due (#1897)', async () => {
    const sample = vi.fn<Sample>(() => Promise.resolve([1, 2, 3]));
    mount(sample);
    await act(async () => {
      readout!.onPointerMove(5, 0);
      await vi.advanceTimersByTimeAsync(40);
      // The press: the Edit view's pointer-down hands the pointer to a stroke, a pan or a pinch.
      readout!.onPointerLeave();
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(sample).not.toHaveBeenCalled();
    expect(shown).toBeNull();
    // Hovering again after the gesture reads again.
    await hover(6);
    expect(sample).toHaveBeenCalledTimes(1);
    expect(shown).toEqual([1, 2, 3]);
  });

  it('keeps one read out at a time', async () => {
    let answer: (rgb: Rgb) => void = () => undefined;
    const sample = vi.fn<Sample>(() => new Promise<Rgb>((resolve) => (answer = resolve)));
    mount(sample);
    await hover(5);
    await hover(6);
    await hover(7);
    expect(sample).toHaveBeenCalledTimes(1);
    await act(async () => answer([4, 5, 6]));
    expect(shown).toEqual([4, 5, 6]);
    await hover(8);
    expect(sample).toHaveBeenCalledTimes(2);
  });

  it('keeps what it shows while the engine is busy and asks again while the pointer stays', async () => {
    const answers: (Rgb | 'busy')[] = [[7, 8, 9], 'busy', 'busy', [1, 1, 1]];
    const sample = vi.fn<Sample>(() => Promise.resolve(answers.shift() ?? null));
    mount(sample);
    await hover(5);
    expect(shown).toEqual([7, 8, 9]);
    await hover(6);
    expect(sample).toHaveBeenCalledTimes(2);
    expect(shown).toEqual([7, 8, 9]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(sample).toHaveBeenCalledTimes(4);
    expect(sample).toHaveBeenLastCalledWith(6, 0);
    expect(shown).toEqual([1, 1, 1]);
  });

  it('stops asking again once the pointer leaves', async () => {
    const sample = vi.fn<Sample>(() => Promise.resolve('busy' as const));
    mount(sample);
    await hover(5);
    expect(sample).toHaveBeenCalledTimes(1);
    act(() => readout!.onPointerLeave());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(sample).toHaveBeenCalledTimes(1);
  });
});
