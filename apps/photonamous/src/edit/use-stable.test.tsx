// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { useStable } from './use-stable';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
const seen: unknown[] = [];

function Probe({ value }: { value: unknown }) {
  seen.push(useStable(value));
  return null;
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  seen.length = 0;
});

describe('useStable', () => {
  it('keeps the first of equal values and takes a changed one', () => {
    root = createRoot(document.createElement('div'));
    const a = { left: 1, top: 2 };
    act(() => root?.render(<Probe value={a} />));
    act(() => root?.render(<Probe value={{ left: 1, top: 2 }} />));
    const b = { left: 1, top: 3 };
    act(() => root?.render(<Probe value={b} />));
    act(() => root?.render(<Probe value={null} />));
    expect(seen[0]).toBe(a);
    expect(seen[1]).toBe(a);
    expect(seen[2]).toBe(b);
    expect(seen[3]).toBeNull();
  });
});
