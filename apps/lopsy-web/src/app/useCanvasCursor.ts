import { useCallback, useEffect, useState } from 'react';
import type { RefObject } from 'react';
import { useUIStore } from './ui-store';
import { useEditorStore } from './editor-store';
import { useToolSettingsStore } from './tool-settings-store';
import { getCursorForHandle } from '../tools/transform/transform';
import type { TransformHandle } from '../tools/transform/transform';
import type { ToolId, Point } from '../types';
import { showsGrabCursor, type PointerMode } from './pointer-mode';
import { pressGrabsHandle, usesTransformHandles } from './interactions/handle-tools';
import { getLayerTransformBox } from './interactions/layer-transform';
import { getTextTransformTarget } from './interactions/text-transform-handlers';
import { hitTestTransformHandle } from './interactions/transform-handlers';
import styles from './App.module.css';

function isPathEditMode(): boolean {
  const ui = useUIStore.getState();
  const editor = useEditorStore.getState();
  return ui.activeTool === 'path' && editor.selectedPathId !== null;
}

type BrushTool = 'brush' | 'pencil' | 'eraser' | 'stamp' | 'healing' | 'dodge' | 'sponge';

const BRUSH_TOOLS: ReadonlySet<string> = new Set<BrushTool>([
  'brush',
  'pencil',
  'eraser',
  'stamp',
  'healing',
  'dodge',
  'sponge',
]);

function isBrushTool(tool: ToolId): tool is BrushTool {
  return BRUSH_TOOLS.has(tool);
}

function getToolSize(tool: BrushTool, settings: ReturnType<typeof useToolSettingsStore.getState>): number {
  switch (tool) {
    case 'brush':
    case 'dodge':
      return settings.settings.brush.size;
    case 'sponge':
      return settings.settings.sponge.size;
    case 'pencil':
      return settings.settings.pencil.size;
    case 'eraser':
      return settings.settings.eraser.size;
    case 'stamp':
      return settings.settings.stamp.size;
    case 'healing':
      return settings.settings.healing.size;
  }
}

function getCursorClassForTool(tool: ToolId): string {
  switch (tool) {
    case 'move':
      return styles.canvasMove ?? '';
    case 'text':
      return styles.canvasText ?? '';
    // These draw their own cursor on the overlay: the brushes' outline, the
    // Eyedropper's loupe.
    case 'brush':
    case 'pencil':
    case 'eraser':
    case 'stamp':
    case 'healing':
    case 'dodge':
    case 'sponge':
    case 'eyedropper':
      return styles.canvasNone ?? '';
    case 'marquee-rect':
    case 'marquee-ellipse':
    case 'lasso':
    case 'lasso-magnetic':
    case 'wand':
    case 'fill':
    case 'gradient':
    case 'shape':
    case 'crop':
    case 'path':
      return styles.canvasCrosshair ?? '';
    default:
      return styles.canvasCrosshair ?? '';
  }
}

const HANDLE_CURSOR_MAP: Record<string, string> = {
  'nwse-resize': styles.canvasNwseResize ?? '',
  'ns-resize': styles.canvasNsResize ?? '',
  'nesw-resize': styles.canvasNeswResize ?? '',
  'ew-resize': styles.canvasEwResize ?? '',
  'crosshair': styles.canvasCrosshair ?? '',
};

function getCursorClassForHandle(handle: TransformHandle): string {
  const cursorValue = getCursorForHandle(handle);
  return HANDLE_CURSOR_MAP[cursorValue] ?? styles.canvasPointer ?? '';
}

interface ComboModifiers {
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

const NO_MODIFIERS: ComboModifiers = { shiftKey: false, altKey: false };

/**
 * Shift / Alt as currently held, updated on every key press and release so
 * the cursor can change while the pointer sits still over a handle.
 */
function useComboModifiers(): ComboModifiers {
  const [modifiers, setModifiers] = useState<ComboModifiers>(NO_MODIFIERS);
  useEffect(() => {
    const update = (e: KeyboardEvent) => {
      setModifiers((prev) => (prev.shiftKey === e.shiftKey && prev.altKey === e.altKey
        ? prev
        : { shiftKey: e.shiftKey, altKey: e.altKey }));
    };
    const reset = () => setModifiers(NO_MODIFIERS);
    window.addEventListener('keydown', update, true);
    window.addEventListener('keyup', update, true);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('keydown', update, true);
      window.removeEventListener('keyup', update, true);
      window.removeEventListener('blur', reset);
    };
  }, []);
  return modifiers;
}

export function useCanvasCursor(
  containerRef: RefObject<HTMLDivElement | null>,
  pointerMode: PointerMode,
): {
  updateHoveredHandle: (canvasPos: Point) => void;
} {
  const activeTool = useUIStore((s) => s.activeTool);
  const hoveredHandle = useUIStore((s) => s.activeTransformHandle);
  const transform = useUIStore((s) => s.transform);
  const isLiquifyOpen = useUIStore((s) => s.liquify !== null);
  const rulerHover = useUIStore((s) => s.rulerHover);
  const selectionActive = useEditorStore((s) => s.selection.active);
  const selectedPathId = useEditorStore((s) => s.selectedPathId);
  const comboModifiers = useComboModifiers();

  // Compute cursor class
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let cursorClass: string;

    if (rulerHover) {
      cursorClass = styles.canvasDefault ?? '';
    } else if (showsGrabCursor(pointerMode)) {
      cursorClass = styles.canvasGrab ?? '';
    } else if (isLiquifyOpen) {
      cursorClass = styles.canvasNone ?? '';
    } else if (hoveredHandle && pressGrabsHandle(activeTool, comboModifiers)) {
      cursorClass = getCursorClassForHandle(hoveredHandle);
    } else if (isPathEditMode()) {
      cursorClass = styles.canvasDefault ?? '';
    } else {
      cursorClass = getCursorClassForTool(activeTool);
    }

    // Remove all cursor classes, then add the current one
    const allCursorClasses = [
      styles.canvasCrosshair,
      styles.canvasNone,
      styles.canvasMove,
      styles.canvasText,
      styles.canvasGrab,
      styles.canvasPointer,
      styles.canvasNwseResize,
      styles.canvasNsResize,
      styles.canvasNeswResize,
      styles.canvasEwResize,
      styles.canvasDefault,
    ].filter(Boolean) as string[];

    container.classList.remove(...allCursorClasses);
    if (cursorClass) {
      container.classList.add(cursorClass);
    }
  }, [containerRef, pointerMode, activeTool, hoveredHandle, transform, isLiquifyOpen, rulerHover, selectionActive, selectedPathId, comboModifiers]);

  // Hit test transform handles on hover
  const updateHoveredHandle = useCallback(
    (canvasPos: Point) => {
      const uiState = useUIStore.getState();
      const editorState = useEditorStore.getState();
      // With no marquee the Move tool's handles frame the selected layers.
      const currentTransform = editorState.selection.active ? uiState.transform : getLayerTransformBox();
      const textTarget = getTextTransformTarget();

      if (textTarget) {
        const hit = hitTestTransformHandle(canvasPos, textTarget.state, editorState.viewport.zoom);
        if (hit !== uiState.activeTransformHandle) {
          uiState.setActiveTransformHandle(hit);
        }
      } else if (currentTransform && usesTransformHandles(uiState.activeTool)) {
        // Only the tools a handle press reaches get the resize cursor; the
        // rest (Wand, Fill, …) get the press, so they keep their own cursor.
        const hit = hitTestTransformHandle(canvasPos, currentTransform, editorState.viewport.zoom);
        if (hit !== uiState.activeTransformHandle) {
          uiState.setActiveTransformHandle(hit);
        }
      } else if (uiState.activeTransformHandle !== null) {
        uiState.setActiveTransformHandle(null);
      }
    },
    [],
  );

  return { updateHoveredHandle };
}

export interface BrushCursorInfo {
  readonly size: number;
  readonly shape: 'circle' | 'square';
  readonly tip: import('../types/brush').BrushTipData | null;
  readonly angle: number;
}

export function getBrushCursorInfo(tool: ToolId): BrushCursorInfo | null {
  if (!isBrushTool(tool)) return null;
  const settings = useToolSettingsStore.getState();
  return {
    size: getToolSize(tool, settings),
    shape: tool === 'pencil' ? 'square' : 'circle',
    tip: tool === 'brush' ? settings.activeBrushTip : null,
    angle: tool === 'brush' ? (settings.settings.brush.angle * Math.PI) / 180 : 0,
  };
}
