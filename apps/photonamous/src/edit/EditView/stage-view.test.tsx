// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import type { View } from '../../engine/viewport';
import { stageBoxOf, useEngineView } from './stage-view';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('stageBoxOf', () => {
  it('centres the image on the stage, moved by the pan and scaled by the zoom', () => {
    const view: View = { zoom: 0.5, panX: 10, panY: -20, isFit: false };
    expect(stageBoxOf({ width: 400, height: 200 }, { width: 1000, height: 600 }, view)).toEqual({ left: 410, top: 230, width: 200, height: 100 });
  });

  it('is null until the size, the stage and the view are known', () => {
    const view: View = { zoom: 1, panX: 0, panY: 0, isFit: true };
    expect(stageBoxOf(null, { width: 1, height: 1 }, view)).toBeNull();
    expect(stageBoxOf({ width: 1, height: 1 }, null, view)).toBeNull();
    expect(stageBoxOf({ width: 1, height: 1 }, { width: 1, height: 1 }, null)).toBeNull();
  });
});

let root: Root | null = null;
const seen: (View | null)[] = [];

function Probe({ engine }: { engine: Parameters<typeof useEngineView>[0] }) {
  seen.push(useEngineView(engine));
  return null;
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  seen.length = 0;
});

describe('useEngineView', () => {
  it('follows the engine’s view changes, and redraws only for a new view', () => {
    let view: View = { zoom: 1, panX: 0, panY: 0, isFit: true };
    const listeners = new Set<(v: View) => void>();
    const engine = {
      getView: () => view,
      onViewChange: (listener: (v: View) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    root = createRoot(document.createElement('div'));
    act(() => root?.render(<Probe engine={engine} />));
    expect(seen.at(-1)).toBe(view);
    const renders = seen.length;
    // The same view again (a redraw that moved nothing) draws nothing.
    act(() => listeners.forEach((l) => l(view)));
    expect(seen.length).toBe(renders);
    view = { zoom: 2, panX: 5, panY: 0, isFit: false };
    act(() => listeners.forEach((l) => l(view)));
    expect(seen.at(-1)).toBe(view);
    act(() => root?.unmount());
    root = null;
    expect(listeners.size).toBe(0);
  });

  it('is null without an engine', () => {
    root = createRoot(document.createElement('div'));
    act(() => root?.render(<Probe engine={null} />));
    expect(seen.at(-1)).toBeNull();
  });
});
