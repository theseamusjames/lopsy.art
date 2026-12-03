// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSaveLater } from './stroke-settings';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
const save = vi.fn();

function Probe({ value }: { value: number }) {
  useSaveLater(value, save);
  return null;
}

beforeEach(() => {
  vi.useFakeTimers();
  save.mockReset();
  root = createRoot(document.createElement('div'));
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  vi.useRealTimers();
});

describe('useSaveLater', () => {
  it('saves once a value has settled, not the value it started with nor each one on the way', () => {
    act(() => root?.render(<Probe value={1} />));
    for (const v of [2, 3, 4]) {
      act(() => root?.render(<Probe value={v} />));
      act(() => vi.advanceTimersByTime(50));
    }
    expect(save).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(400));
    expect(save.mock.calls).toEqual([[4]]);
  });

  it('saves a value still due when the component goes', () => {
    act(() => root?.render(<Probe value={1} />));
    act(() => root?.render(<Probe value={7} />));
    act(() => root?.unmount());
    root = null;
    expect(save.mock.calls).toEqual([[7]]);
  });
});
