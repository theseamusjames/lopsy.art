import { describe, it, expect, vi, beforeEach } from 'vitest';

const calls: string[] = [];
const engine = {};

vi.mock('../MenuBar/mesh-warp-actions', () => ({
  beginMeshWarpPreview: () => calls.push('begin'),
  cancelMeshWarpPreview: () => calls.push('cancel'),
  previewMeshWarp: () => calls.push('preview'),
}));
vi.mock('../../engine-wasm/engine-state', () => ({ getEngine: () => engine }));
vi.mock('../../engine-wasm/engine-sync', () => ({
  syncSelection: (_engine: unknown, selection: { bounds: unknown }) => calls.push(`sync ${JSON.stringify(selection.bounds)}`),
}));

import { withMeshWarpSessionKept } from './mesh-warp-history';
import { useEditorStore } from '../editor-store';
import { useUIStore } from '../ui-store';
import { createIdentityGrid } from '../../filters/mesh-warp';
import type { SelectionData } from '../store/types';
import { EMPTY_SELECTION } from '../store/types';

function marquee(x: number, y: number, width: number, height: number): SelectionData {
  return { active: true, bounds: { x, y, width, height }, mask: new Uint8ClampedArray(16), maskWidth: 4, maskHeight: 4 };
}

function openSession(previewActive: boolean): void {
  useUIStore.setState({
    meshWarp: {
      grid: createIdentityGrid(4, 4),
      gridSize: 4,
      bounds: { x: 150, y: 150, width: 500, height: 300 },
      dragging: null,
      hovered: null,
      previewActive,
    },
  });
}

const sessionSelection = marquee(150, 150, 500, 300);
const entrySelection = marquee(20, 500, 100, 60);

/** Stands in for an undo that restores an entry carrying its own marquee. */
function jumpToEntry(): void {
  calls.push('jump');
  useEditorStore.setState({ selection: entrySelection });
}

describe('withMeshWarpSessionKept (#2084)', () => {
  beforeEach(() => {
    calls.length = 0;
    useEditorStore.setState({ selection: sessionSelection });
    useUIStore.setState({ meshWarp: null, transform: null });
  });

  it('keeps the session selection and re-arms the preview on it', () => {
    openSession(true);
    withMeshWarpSessionKept(jumpToEntry);
    expect(useEditorStore.getState().selection).toBe(sessionSelection);
    expect(calls).toEqual(['cancel', 'jump', `sync ${JSON.stringify(sessionSelection.bounds)}`, 'begin', 'preview']);
  });

  it('keeps the session selection with Preview off, so Apply warps through it', () => {
    openSession(false);
    withMeshWarpSessionKept(jumpToEntry);
    expect(useEditorStore.getState().selection).toBe(sessionSelection);
    expect(calls).toEqual(['jump', `sync ${JSON.stringify(sessionSelection.bounds)}`]);
  });

  it('keeps the session layer active when the entry was made on another layer', () => {
    const doc = useEditorStore.getState().document;
    const sessionLayer = doc.layers[0]!.id;
    useEditorStore.setState({ document: { ...doc, activeLayerId: sessionLayer } });
    const other = { ...doc.layers[0]!, id: 'other-layer' };
    openSession(true);
    withMeshWarpSessionKept(() => {
      const cur = useEditorStore.getState().document;
      useEditorStore.setState({
        document: { ...cur, layers: [...cur.layers, other], layerOrder: [...cur.layerOrder, other.id], activeLayerId: other.id },
      });
    });
    expect(useEditorStore.getState().document.activeLayerId).toBe(sessionLayer);
  });

  it('leaves the restored active layer when the session layer is gone', () => {
    const doc = useEditorStore.getState().document;
    useEditorStore.setState({ document: { ...doc, activeLayerId: 'removed-layer' } });
    openSession(false);
    withMeshWarpSessionKept(() => {
      useEditorStore.setState({ document: { ...useEditorStore.getState().document, activeLayerId: doc.layers[0]!.id } });
    });
    expect(useEditorStore.getState().document.activeLayerId).toBe(doc.layers[0]!.id);
  });

  it('keeps a session opened with no selection selection-free', () => {
    useEditorStore.setState({ selection: EMPTY_SELECTION });
    openSession(true);
    withMeshWarpSessionKept(jumpToEntry);
    expect(useEditorStore.getState().selection).toBe(EMPTY_SELECTION);
  });

  it('lets the history entry restore its selection when no session is open', () => {
    withMeshWarpSessionKept(jumpToEntry);
    expect(useEditorStore.getState().selection).toBe(entrySelection);
    expect(calls).toEqual(['jump']);
  });

  it('keeps the session selection when the jump throws', () => {
    openSession(true);
    expect(() => withMeshWarpSessionKept(() => {
      jumpToEntry();
      throw new Error('boom');
    })).toThrow('boom');
    expect(useEditorStore.getState().selection).toBe(sessionSelection);
    expect(calls.slice(-2)).toEqual(['begin', 'preview']);
  });
});
