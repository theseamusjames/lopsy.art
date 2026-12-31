import { useUIStore } from '../ui-store';
import { useEditorStore } from '../editor-store';
import { getEngine } from '../../engine-wasm/engine-state';
import { syncSelection } from '../../engine-wasm/engine-sync';
import {
  beginMeshWarpPreview,
  cancelMeshWarpPreview,
  previewMeshWarp,
} from '../MenuBar/mesh-warp-actions';

/**
 * Takes a previewed Mesh Warp off the layer before an undo/redo. The preview
 * keeps a copy of the layer it was armed on and writes the warp into the
 * layer itself, so a history jump left armed would snapshot the warped
 * preview for redo and Apply would blit the pre-undo copy back (#1591).
 * Returns whether a preview was suspended.
 */
export function suspendMeshWarpPreview(): boolean {
  const session = useUIStore.getState().meshWarp;
  if (!session?.previewActive) return false;
  cancelMeshWarpPreview();
  return true;
}

/** Re-arms the preview on the restored layer after a history jump. */
export function resumeMeshWarpPreview(): void {
  const session = useUIStore.getState().meshWarp;
  if (!session?.previewActive) return;
  beginMeshWarpPreview();
  previewMeshWarp(session.grid, session.bounds);
}

/** Makes `layerId` active again when the restored document still holds it. */
function keepActiveLayer(layerId: string | null): void {
  const editor = useEditorStore.getState();
  if (!layerId || editor.document.activeLayerId === layerId) return;
  if (!editor.document.layers.some((l) => l.id === layerId)) return;
  editor.setActiveLayer(layerId);
}

/**
 * Runs an undo/redo inside an open Mesh Warp session. The session's grid
 * covers the selection it was opened on, and the warp is written through
 * the selection mask, so a history entry's own selection coming back would
 * confine the warp to a box that no longer holds what the grid shows: the
 * preview went flat and Apply committed nothing (#2084). An entry made on
 * another layer also brought that layer back as the active one, and the
 * preview and Apply warp the active layer. The session keeps its selection
 * (and the Move tool's handle box round it) and its layer across the jump,
 * and a live preview is taken off the layer first and re-armed on the
 * restored pixels after.
 */
export function withMeshWarpSessionKept(jump: () => void): void {
  if (!useUIStore.getState().meshWarp) {
    jump();
    return;
  }
  const selection = useEditorStore.getState().selection;
  const layerId = useEditorStore.getState().document.activeLayerId;
  const transform = useUIStore.getState().transform;
  const isSuspended = suspendMeshWarpPreview();
  try {
    jump();
  } finally {
    if (useEditorStore.getState().selection !== selection) {
      useEditorStore.setState({ selection });
      const engine = getEngine();
      if (engine) syncSelection(engine, selection);
    }
    if (useUIStore.getState().transform !== transform) useUIStore.getState().setTransform(transform);
    keepActiveLayer(layerId);
    if (isSuspended) resumeMeshWarpPreview();
  }
}
