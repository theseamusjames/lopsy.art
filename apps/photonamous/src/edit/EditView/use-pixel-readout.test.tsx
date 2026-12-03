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

function View({ sample }: { sample: (x: number, y: number) => Promise<Rgb | null> }) {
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

function mount(sample: (x: number, y: number) => Promise<Rgb | null>): void {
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
});
