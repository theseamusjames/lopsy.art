import { useCallback, useRef, useSyncExternalStore } from 'react';
import type { DevelopEngine } from '../../engine/develop-engine';

/** What the Edit view draws from the engine's state, read at once and kept while it holds the same data. */
export interface EngineSnapshot {
  /** The image the screen shows, in document pixels. */
  readonly imageSize: ReturnType<DevelopEngine['imageSize']>;
  /** Where masks and spots are drawn on the photo. */
  readonly areaFrame: ReturnType<DevelopEngine['areaFrame']>;
  /** The framed full size and the photo's own framed size, for Crop. */
  readonly fullImageSize: ReturnType<DevelopEngine['fullImageSize']>;
  readonly ownFramedSize: ReturnType<DevelopEngine['ownFramedSize']>;
  readonly isLoadingFull: boolean;
  readonly isLoadingDetail: boolean;
  readonly loadingProgress: number | null;
  readonly fullSizeNote: ReturnType<DevelopEngine['fullSizeNote']>;
}

export type SnapshotEngine = Pick<
  DevelopEngine,
  'imageSize' | 'areaFrame' | 'fullImageSize' | 'ownFramedSize' | 'isLoadingFullResolution' | 'isLoadingDetail' | 'loadingProgress' | 'fullSizeNote' | 'onViewChange'
>;

export const NO_ENGINE_SNAPSHOT: EngineSnapshot = {
  imageSize: null,
  areaFrame: null,
  fullImageSize: null,
  ownFramedSize: null,
  isLoadingFull: false,
  isLoadingDetail: false,
  loadingProgress: null,
  fullSizeNote: null,
};

function read(engine: SnapshotEngine): EngineSnapshot {
  return {
    imageSize: engine.imageSize(),
    areaFrame: engine.areaFrame(),
    fullImageSize: engine.fullImageSize(),
    ownFramedSize: engine.ownFramedSize(),
    isLoadingFull: engine.isLoadingFullResolution(),
    isLoadingDetail: engine.isLoadingDetail(),
    loadingProgress: engine.loadingProgress(),
    fullSizeNote: engine.fullSizeNote(),
  };
}

/**
 * The engine's state as one immutable snapshot (10.5), published to React
 * through `useSyncExternalStore`: the Edit view renders again when the
 * engine says its view changed (a pan, a zoom, a resample caught up, a
 * load's progress or end), and reads the snapshot rather than calling the
 * engine's getters during render. The snapshot is read afresh on every
 * render as well, so nothing is older than it was when the getters were
 * called directly, and it is the same object while it holds the same data,
 * so what is memoised on it is not rebuilt.
 */
export function useEngineSnapshot(engine: SnapshotEngine | null): EngineSnapshot {
  const kept = useRef<{ readonly engine: SnapshotEngine | null; readonly key: string; readonly snapshot: EngineSnapshot }>({
    engine: null,
    key: '',
    snapshot: NO_ENGINE_SNAPSHOT,
  });
  const subscribe = useCallback((onChange: () => void) => (engine ? engine.onViewChange(() => onChange()) : () => undefined), [engine]);
  const getSnapshot = useCallback(() => {
    if (!engine) return NO_ENGINE_SNAPSHOT;
    const next = read(engine);
    const key = JSON.stringify(next);
    if (kept.current.engine !== engine || kept.current.key !== key) kept.current = { engine, key, snapshot: next };
    return kept.current.snapshot;
  }, [engine]);
  return useSyncExternalStore(subscribe, getSnapshot);
}
