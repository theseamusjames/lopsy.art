import { useCallback, useEffect, useMemo } from 'react';
import {
  attachGestureSession,
  cancelHoldTimer,
  gestureDown,
  gestureMove,
  gestureUp,
  nudgeMove,
  nudgeSelection,
} from './interactions/gesture-session';
import type { GestureEnvironment, ToolEvent } from './interactions/gesture-session';

import { useEditorStore } from './editor-store';
import type { Point } from '../types';

export function useCanvasInteraction(
  screenToCanvas: (screenX: number, screenY: number) => Point,
  containerRef: React.RefObject<HTMLDivElement | null>,
  screenToPixel?: (screenX: number, screenY: number) => Point,
  screenToExact?: (screenX: number, screenY: number) => Point,
) {
  // Clean up the hold timer on unmount
  useEffect(() => cancelHoldTimer, []);

  useEffect(() => attachGestureSession(), []);

  const env = useMemo<GestureEnvironment>(
    () => ({
      toCanvas: (clientX: number, clientY: number): Point | null => {
        const rect = containerRef.current?.getBoundingClientRect();
        if (!rect) return null;
        return screenToCanvas(clientX - rect.left, clientY - rect.top);
      },
      toPixel: (clientX: number, clientY: number): Point | undefined => {
        const rect = containerRef.current?.getBoundingClientRect();
        if (!rect || !screenToPixel) return undefined;
        return screenToPixel(clientX - rect.left, clientY - rect.top);
      },
      toExact: (clientX: number, clientY: number): Point | null => {
        const rect = containerRef.current?.getBoundingClientRect();
        if (!rect || !screenToExact) return null;
        return screenToExact(clientX - rect.left, clientY - rect.top);
      },
      pointerStep: () => 1 / useEditorStore.getState().viewport.zoom,
    }),
    [screenToCanvas, containerRef, screenToPixel, screenToExact],
  );

  const handleToolDown = useCallback((e: ToolEvent) => gestureDown(e, env), [env]);
  const handleToolMove = useCallback((e: ToolEvent) => gestureMove(e, env), [env]);
  const handleToolUp = useCallback((e: ToolEvent) => gestureUp(e, env), [env]);

  return { handleToolDown, handleToolMove, handleToolUp, nudgeMove, nudgeSelection };
}
