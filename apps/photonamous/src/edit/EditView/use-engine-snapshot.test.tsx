// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { NO_ENGINE_SNAPSHOT, useEngineSnapshot, type EngineSnapshot, type SnapshotEngine } from './use-engine-snapshot';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
const seen: EngineSnapshot[] = [];

function Probe({ engine }: { engine: SnapshotEngine | null }) {
  seen.push(useEngineSnapshot(engine));
  return null;
}

/** An engine whose size and loading can be changed, telling its listeners when asked. */
function fakeEngine() {
  const listeners = new Set<() => void>();
  const state = { width: 100, loading: false };
  const engine = {
    imageSize: () => ({ width: state.width, height: 50 }),
    areaFrame: () => null,
    fullImageSize: () => null,
    ownFramedSize: () => null,
    isLoadingFullResolution: () => state.loading,
    isLoadingDetail: () => false,
    loadingProgress: () => null,
    fullSizeNote: () => null,
    onViewChange: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  } as unknown as SnapshotEngine;
  const tell = () => act(() => listeners.forEach((l) => l()));
  return { engine, state, tell };
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  seen.length = 0;
});

describe('useEngineSnapshot', () => {
  it('is empty with no engine', () => {
    root = createRoot(document.createElement('div'));
    act(() => root?.render(<Probe engine={null} />));
    expect(seen.at(-1)).toBe(NO_ENGINE_SNAPSHOT);
  });

  it('renders again when the engine tells of a change, and keeps the same object while nothing changed', () => {
    const { engine, state, tell } = fakeEngine();
    root = createRoot(document.createElement('div'));
    act(() => root?.render(<Probe engine={engine} />));
    const first = seen.at(-1);
    expect(first?.imageSize).toEqual({ width: 100, height: 50 });
    act(() => root?.render(<Probe engine={engine} />));
    expect(seen.at(-1)).toBe(first);
    state.loading = true;
    state.width = 200;
    tell();
    expect(seen.at(-1)?.isLoadingFull).toBe(true);
    expect(seen.at(-1)?.imageSize).toEqual({ width: 200, height: 50 });
  });
});
