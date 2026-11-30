// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Json } from '@lopsy/photos-core/library/types';
import { GRID_LINGER_MS } from '../straighten-grid';
import { useStraightenGrid, type StraightenGrid } from './use-straighten-grid';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Props {
  readonly draft: Readonly<Record<string, Json>> | null;
  readonly isAllowed: boolean;
  readonly photo: string;
}

/** Renders the hook and keeps what it answered last, and how many times it rendered. */
function harness() {
  const seen: { grid: StraightenGrid | null; renders: number } = { grid: null, renders: 0 };
  function Probe({ draft, isAllowed, photo }: Props) {
    seen.grid = useStraightenGrid(draft, isAllowed, photo);
    seen.renders += 1;
    return null;
  }
  return { seen, Probe };
}

describe('useStraightenGrid', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
  });

  it('shows while the angle is dragged, and for its moment after the change is committed', () => {
    const { seen, Probe } = harness();
    act(() => root.render(<Probe draft={null} isAllowed photo="a" />));
    expect(seen.grid?.isShown).toBe(false);
    act(() => root.render(<Probe draft={{ 'framing.angle': 1 }} isAllowed photo="a" />));
    expect(seen.grid?.isShown).toBe(true);
    // Held still: no time ends it while the drag goes on.
    act(() => vi.advanceTimersByTime(GRID_LINGER_MS * 5));
    expect(seen.grid?.isShown).toBe(true);
    // Let go: the draft is gone and the commit lingers.
    act(() => {
      seen.grid?.linger();
      root.render(<Probe draft={null} isAllowed photo="a" />);
    });
    expect(seen.grid?.isShown).toBe(true);
    act(() => vi.advanceTimersByTime(GRID_LINGER_MS - 1));
    expect(seen.grid?.isShown).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(seen.grid?.isShown).toBe(false);
  });

  it('a later step starts the moment again; a quick run of steps renders only when it comes and goes', () => {
    const { seen, Probe } = harness();
    act(() => root.render(<Probe draft={null} isAllowed photo="a" />));
    const before = seen.renders;
    for (let i = 0; i < 5; i++) {
      act(() => seen.grid?.linger());
      act(() => vi.advanceTimersByTime(GRID_LINGER_MS / 2));
      expect(seen.grid?.isShown).toBe(true);
    }
    expect(seen.renders - before).toBe(1);
    act(() => vi.advanceTimersByTime(GRID_LINGER_MS / 2));
    expect(seen.grid?.isShown).toBe(false);
    expect(seen.renders - before).toBe(2);
  });

  it('ends at once when asked, with another photo, and never shows where it is not allowed', () => {
    const { seen, Probe } = harness();
    act(() => root.render(<Probe draft={null} isAllowed photo="a" />));
    act(() => seen.grid?.linger());
    act(() => seen.grid?.end());
    expect(seen.grid?.isShown).toBe(false);

    act(() => seen.grid?.linger());
    act(() => root.render(<Probe draft={null} isAllowed photo="b" />));
    expect(seen.grid?.isShown).toBe(false);

    act(() => root.render(<Probe draft={{ 'framing.angle': 3 }} isAllowed={false} photo="b" />));
    expect(seen.grid?.isShown).toBe(false);
  });
});
