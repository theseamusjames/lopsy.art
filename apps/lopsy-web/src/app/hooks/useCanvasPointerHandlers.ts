import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { requestCursorSample } from '../cursor-sample/cursor-sampler';
import type { ToolEvent } from '../interactions/gesture-session';
import { useEditorStore } from '../editor-store';
import { useUIStore } from '../ui-store';
import { isPanning, POINTER_IDLE, type PointerMode } from '../pointer-mode';
import { RULER_SIZE } from '../rendering/ruler-constants';
import { snapGuideToFraction } from '../rendering/guide-snap';
import { updatePaintLinePreview } from '../interactions/paint-line-preview';
import { zoomAtPoint, type ViewTransform } from '../../utils/zoom-at-point';

interface Point {
  x: number;
  y: number;
}

interface PointerHandlerDeps {
  containerRef: RefObject<HTMLDivElement | null>;
  screenToCanvas: (screenX: number, screenY: number) => Point;
  screenToPixel: (screenX: number, screenY: number) => Point;
  pointerMode: PointerMode;
  setPointerMode: (next: PointerMode | ((prev: PointerMode) => PointerMode)) => void;
  handleToolDown: (e: ToolEvent) => void;
  handleToolMove: (e: ToolEvent) => void;
  handleToolUp: (e: ToolEvent) => void;
  updateHoveredHandle: (pos: Point) => void;
}

export interface CanvasPointerHandlers {}

interface PointerState {
  id: number;
  clientX: number;
  clientY: number;
  type: 'mouse' | 'pen' | 'touch';
}

interface GestureState {
  active: boolean;
  startZoom: number;
  startPanX: number;
  startPanY: number;
  startDist: number;
  startMidX: number;
  startMidY: number;
}

function midpointOfTouches(pointers: Map<number, PointerState>): { midX: number; midY: number; dist: number } | null {
  const touches: PointerState[] = [];
  for (const p of pointers.values()) {
    if (p.type === 'touch') touches.push(p);
    if (touches.length === 2) break;
  }
  if (touches.length < 2) return null;
  const a = touches[0]!;
  const b = touches[1]!;
  return {
    midX: (a.clientX + b.clientX) / 2,
    midY: (a.clientY + b.clientY) / 2,
    dist: Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY),
  };
}

/** Safari's non-standard GestureEvent, which the DOM lib doesn't declare. */
interface SafariGestureEvent extends UIEvent {
  readonly scale: number;
  readonly clientX: number;
  readonly clientY: number;
}

function isSafariGestureEvent(e: Event): e is SafariGestureEvent {
  return 'scale' in e && 'clientX' in e && 'clientY' in e;
}

function countTouchPointers(pointers: Map<number, PointerState>): number {
  let n = 0;
  for (const p of pointers.values()) if (p.type === 'touch') n++;
  return n;
}

function isInsideRect(rect: DOMRect, x: number, y: number): boolean {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

export function useCanvasPointerHandlers({
  containerRef,
  screenToCanvas,
  screenToPixel,
  pointerMode,
  setPointerMode,
  handleToolDown,
  handleToolMove,
  handleToolUp,
  updateHoveredHandle,
}: PointerHandlerDeps): CanvasPointerHandlers {
  const viewport = useEditorStore((s) => s.viewport);
  const setZoom = useEditorStore((s) => s.setZoom);
  const setPan = useEditorStore((s) => s.setPan);

  const showRulers = useUIStore((s) => s.showRulers);
  const showGuides = useUIStore((s) => s.showGuides);
  const guides = useUIStore((s) => s.guides);
  const addGuide = useUIStore((s) => s.addGuide);
  const setHoveredGuide = useUIStore((s) => s.setHoveredGuide);
  const setRulerHover = useUIStore((s) => s.setRulerHover);
  const openModal = useUIStore((s) => s.openModal);
  const closeModal = useUIStore((s) => s.closeModal);
  const closeModalOfKind = useUIStore((s) => s.closeModalOfKind);

  const pointersRef = useRef<Map<number, PointerState>>(new Map());
  const gestureRef = useRef<GestureState>({
    active: false,
    startZoom: 1,
    startPanX: 0,
    startPanY: 0,
    startDist: 0,
    startMidX: 0,
    startMidY: 0,
  });
  const toolPointerIdRef = useRef<number | null>(null);

  // Latest-ref pattern: handlers attached to window close over the first
  // render's deps. We keep a ref that the render phase always writes to and
  // the listeners read from, so the listeners always see current state.
  const depsRef = useRef({
    containerRef, screenToCanvas, screenToPixel, pointerMode, setPointerMode,
    handleToolDown, handleToolMove, handleToolUp, updateHoveredHandle,
    viewport, setZoom, setPan,
    showRulers, showGuides, guides,
    addGuide, setHoveredGuide, setRulerHover,
    openModal, closeModal, closeModalOfKind,
  });
  depsRef.current = {
    containerRef, screenToCanvas, screenToPixel, pointerMode, setPointerMode,
    handleToolDown, handleToolMove, handleToolUp, updateHoveredHandle,
    viewport, setZoom, setPan,
    showRulers, showGuides, guides,
    addGuide, setHoveredGuide, setRulerHover,
    openModal, closeModal, closeModalOfKind,
  };

  const pendingCursorRef = useRef<{ pos: Point; pixel: Point } | null>(null);
  const cursorRafRef = useRef(0);
  const flushCursorPosition = useCallback((pos: Point, pixel: Point) => {
    pendingCursorRef.current = { pos, pixel };
    if (cursorRafRef.current) return;
    cursorRafRef.current = requestAnimationFrame(() => {
      cursorRafRef.current = 0;
      if (pendingCursorRef.current) {
        useUIStore.getState().setCursorPosition(pendingCursorRef.current.pos, pendingCursorRef.current.pixel);
        requestCursorSample(pendingCursorRef.current.pixel);
        pendingCursorRef.current = null;
      }
    });
  }, []);

  useEffect(() => {
    function findGuideAtCursor(docX: number, docY: number): string | null {
      for (const guide of depsRef.current.guides) {
        if (guide.orientation === 'vertical' && Math.abs(guide.position - docX) <= 1) return guide.id;
        if (guide.orientation === 'horizontal' && Math.abs(guide.position - docY) <= 1) return guide.id;
      }
      return null;
    }

    function startGesture(viewport: typeof depsRef.current.viewport): void {
      const mid = midpointOfTouches(pointersRef.current);
      if (!mid) return;
      gestureRef.current = {
        active: true,
        startZoom: viewport.zoom,
        startPanX: viewport.panX,
        startPanY: viewport.panY,
        startDist: mid.dist,
        startMidX: mid.midX,
        startMidY: mid.midY,
      };
    }

    const handlePointerDown = (e: PointerEvent): void => {
      const deps = depsRef.current;
      pointersRef.current.set(e.pointerId, {
        id: e.pointerId,
        clientX: e.clientX,
        clientY: e.clientY,
        type: e.pointerType as PointerState['type'],
      });

      // Two-finger touch anywhere in the viewport = pinch/pan gesture.
      // This catches touches starting outside the canvas as well (e.g.,
      // on UI chrome) so the gesture doesn't require both fingers to land
      // precisely on the canvas.
      if (e.pointerType === 'touch' && countTouchPointers(pointersRef.current) === 2) {
        const toolId = toolPointerIdRef.current;
        if (toolId !== null) {
          const toolPointer = pointersRef.current.get(toolId);
          const toolUpEvent: ToolEvent = toolPointer
            ? { clientX: toolPointer.clientX, clientY: toolPointer.clientY, button: e.button, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey, ctrlKey: e.ctrlKey }
            : e;
          deps.handleToolUp(toolUpEvent);
          toolPointerIdRef.current = null;
        }
        startGesture(deps.viewport);
        useUIStore.getState().setIsInteracting(true);
        return;
      }

      if (gestureRef.current.active) return;

      const container = deps.containerRef.current;
      const rect = container?.getBoundingClientRect();
      if (!rect || !container) return;
      // Tool/pan interactions originate from inside the canvas container.
      // DOM ancestry check (not just rect) so pointer events on sibling
      // overlays that visually sit above the canvas — e.g. the effects
      // drawer, positioned right:100% over the canvas area — don't start
      // a tool stroke.
      const target = e.target as Node | null;
      if (!target || !container.contains(target)) return;

      // Space-held + primary, or middle-click, starts a pan.
      if (deps.pointerMode.kind === 'spaceHeld' || e.button === 1) {
        deps.setPointerMode({
          kind: 'panning',
          startScreenX: e.clientX,
          startScreenY: e.clientY,
          startPanX: deps.viewport.panX,
          startPanY: deps.viewport.panY,
        });
        useUIStore.getState().setIsInteracting(true);
        e.preventDefault();
        return;
      }

      if (deps.showRulers && e.button === 0) {
        const screenX = e.clientX - rect.left;
        const screenY = e.clientY - rect.top;

        // The corner swatch is there whenever the rulers are: the guide
        // color also draws the rulers' cursor lines and the symmetry marker,
        // and hiding guides must not hide the only way to change it.
        if (screenX < RULER_SIZE && screenY < RULER_SIZE) {
          const modalNow = useUIStore.getState().modal;
          if (modalNow?.kind === 'guideColor') deps.closeModal();
          else deps.openModal({ kind: 'guideColor' });
          return;
        }
      }

      if (useUIStore.getState().modal?.kind === 'guideColor') {
        deps.closeModalOfKind('guideColor');
      }

      if (deps.showRulers && deps.showGuides && e.button === 0) {
        const screenX = e.clientX - rect.left;
        const screenY = e.clientY - rect.top;
        const isOnHorizontalRuler = screenY < RULER_SIZE && screenX > RULER_SIZE;
        const isOnVerticalRuler = screenX < RULER_SIZE && screenY > RULER_SIZE;

        const canvasPos = deps.screenToCanvas(screenX, screenY);

        if (isOnHorizontalRuler || isOnVerticalRuler) {
          const guideId = findGuideAtCursor(canvasPos.x, canvasPos.y);
          if (guideId) {
            useUIStore.getState().removeGuide(guideId);
          } else if (isOnHorizontalRuler) {
            const doc = useEditorStore.getState().document;
            const pos = e.metaKey || e.ctrlKey
              ? snapGuideToFraction(canvasPos.x, doc.width)
              : canvasPos.x;
            deps.addGuide('vertical', pos);
          } else {
            const doc = useEditorStore.getState().document;
            const pos = e.metaKey || e.ctrlKey
              ? snapGuideToFraction(canvasPos.y, doc.height)
              : canvasPos.y;
            deps.addGuide('horizontal', pos);
          }
          deps.setRulerHover(null);
          return;
        }
      }

      if (e.button === 0) {
        toolPointerIdRef.current = e.pointerId;
        deps.handleToolDown(e);
        useUIStore.getState().setIsInteracting(true);
      }
    };

    const handlePointerMove = (e: PointerEvent): void => {
      const deps = depsRef.current;
      const existing = pointersRef.current.get(e.pointerId);
      if (existing) {
        existing.clientX = e.clientX;
        existing.clientY = e.clientY;
      }

      if (gestureRef.current.active) {
        const mid = midpointOfTouches(pointersRef.current);
        if (!mid || gestureRef.current.startDist <= 0) return;
        const rect = containerRef.current?.getBoundingClientRect();
        if (!rect) return;
        const g = gestureRef.current;
        const next = zoomAtPoint(
          { zoom: g.startZoom, panX: g.startPanX, panY: g.startPanY },
          g.startZoom * (mid.dist / g.startDist),
          { x: g.startMidX - rect.left, y: g.startMidY - rect.top },
          rect,
          { x: mid.midX - rect.left, y: mid.midY - rect.top },
        );
        deps.setZoom(next.zoom);
        deps.setPan(next.panX, next.panY);
        return;
      }

      const rect = deps.containerRef.current?.getBoundingClientRect();
      if (!rect) return;

      const inside = isInsideRect(rect, e.clientX, e.clientY);
      const isToolPointer = toolPointerIdRef.current === e.pointerId;
      const isPan = deps.pointerMode.kind === 'panning';

      useUIStore.getState().setCursorOnCanvas(inside);

      // Outside canvas and not driving any active interaction — ignore.
      if (!inside && !isToolPointer && !isPan) {
        deps.setRulerHover(null);
        return;
      }

      const screenX = e.clientX - rect.left;
      const screenY = e.clientY - rect.top;
      const canvasPos = deps.screenToCanvas(screenX, screenY);
      flushCursorPosition(canvasPos, deps.screenToPixel(screenX, screenY));

      const panning = isPanning(deps.pointerMode);

      if (deps.showGuides && !panning && inside) {
        deps.setHoveredGuide(findGuideAtCursor(canvasPos.x, canvasPos.y));
      }

      // #1060 — a tool drag that crosses a ruler must keep feeding the tool.
      if (deps.showRulers && deps.showGuides && !panning && inside && !isToolPointer) {
        const isOnHorizontalRuler = screenY < RULER_SIZE && screenX > RULER_SIZE;
        const isOnVerticalRuler = screenX < RULER_SIZE && screenY > RULER_SIZE;
        const snap = e.metaKey || e.ctrlKey;

        if (isOnHorizontalRuler) {
          const doc = useEditorStore.getState().document;
          const pos = snap ? snapGuideToFraction(canvasPos.x, doc.width) : canvasPos.x;
          deps.setRulerHover({ orientation: 'vertical', position: pos, screenX, screenY, snap });
          return;
        } else if (isOnVerticalRuler) {
          const doc = useEditorStore.getState().document;
          const pos = snap ? snapGuideToFraction(canvasPos.y, doc.height) : canvasPos.y;
          deps.setRulerHover({ orientation: 'horizontal', position: pos, screenX, screenY, snap });
          return;
        } else {
          deps.setRulerHover(null);
        }
      }

      if (deps.pointerMode.kind === 'panning') {
        const dx = e.clientX - deps.pointerMode.startScreenX;
        const dy = e.clientY - deps.pointerMode.startScreenY;
        deps.setPan(deps.pointerMode.startPanX + dx, deps.pointerMode.startPanY + dy);
      } else if (isToolPointer) {
        deps.updateHoveredHandle(canvasPos);
        // Feed every hardware sample to the tool. Browsers cap pointermove
        // delivery at display refresh (~60 Hz) but stylus/high-polling-rate
        // input reports at 120–240 Hz; the intermediate samples live on
        // event.getCoalescedEvents(). Without them, brush interpolation
        // connects coarse positions with straight lines, producing the
        // visible polygonal segments on fast strokes.
        const coalesced = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
        if (coalesced.length > 1) {
          for (const ce of coalesced) {
            deps.handleToolMove(ce);
          }
        } else {
          deps.handleToolMove(e);
        }
      } else if (toolPointerIdRef.current === null && inside) {
        deps.updateHoveredHandle(canvasPos);
      }

      // #666 — while just hovering (no active tool pointer), update the
      // paint-line preview so shift-hold draws a live line from the last
      // painted point to the cursor. Cmd/meta shows the snapped variant.
      if (!isToolPointer) {
        const meta = e.metaKey || e.ctrlKey;
        updatePaintLinePreview(canvasPos, e.shiftKey, meta, inside);
      }
    };

    const finishPointer = (e: PointerEvent): void => {
      const deps = depsRef.current;
      const wasToolPointer = toolPointerIdRef.current === e.pointerId;
      pointersRef.current.delete(e.pointerId);

      if (gestureRef.current.active) {
        if (countTouchPointers(pointersRef.current) < 2) {
          gestureRef.current.active = false;
        }
      }

      if (deps.pointerMode.kind === 'panning') {
        deps.setPointerMode((prev) => prev.kind === 'panning' ? POINTER_IDLE : prev);
      }

      if (wasToolPointer) {
        toolPointerIdRef.current = null;
        deps.handleToolUp(e);
      }

      // Clear the "any pointer gesture is active" flag once every interaction
      // path is idle. Kept in sync with tool/pan/gesture starts above so
      // NavigatorPanel's scheduler can pause the composite readback for any
      // drag, not just paint strokes (#682).
      const stillGesturing = gestureRef.current.active;
      const stillPanning = deps.pointerMode.kind === 'panning';
      const stillTool = toolPointerIdRef.current !== null;
      if (!stillGesturing && !stillPanning && !stillTool) {
        useUIStore.getState().setIsInteracting(false);
      }
    };

    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', finishPointer);
    window.addEventListener('pointercancel', finishPointer);

    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishPointer);
      window.removeEventListener('pointercancel', finishPointer);
    };
  }, [containerRef, flushCursorPosition]);

  // Attach wheel natively (non-passive) so ctrl+wheel can preventDefault
  // the browser's page-zoom — React's synthetic onWheel is passive and
  // preventDefault inside it warns. Window-level with a target containment
  // check so we pick the event up regardless of whether the canvas
  // container was mounted before this hook ran.
  useEffect(() => {
    // Wheel events are discrete, not pointer-tracked, so we detect the end
    // of a scroll burst with a trailing timeout. Without this, panels that
    // key off `isInteracting` (NavigatorPanel — #711) miss the two most
    // common navigation gestures.
    let wheelEndTimer: ReturnType<typeof setTimeout> | null = null;
    const WHEEL_END_MS = 150;
    // Safari reports trackpad pinch as proprietary gesture events rather than
    // the ctrl+wheel Chrome and Firefox send. The viewport at gesture start is
    // kept because `scale` is cumulative from there, not per event.
    let safariPinchStart: ViewTransform | null = null;
    let safariPinchAnchor: Point | null = null;

    const containerFor = (e: Event): HTMLDivElement | null => {
      const el = containerRef.current;
      const target = e.target as Node | null;
      if (!el || !target || !el.contains(target)) return null;
      return el;
    };

    const onWheel = (e: WheelEvent) => {
      const el = containerFor(e);
      if (!el) return;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        // A Safari pinch already drives zoom; don't double-apply it.
        if (safariPinchStart) return;
        const rect = el.getBoundingClientRect();
        const vp = useEditorStore.getState().viewport;
        const next = zoomAtPoint(
          vp,
          vp.zoom * Math.pow(1.002, -e.deltaY),
          { x: e.clientX - rect.left, y: e.clientY - rect.top },
          rect,
        );
        setZoom(next.zoom);
        setPan(next.panX, next.panY);
      } else {
        const vp = useEditorStore.getState().viewport;
        setPan(vp.panX - e.deltaX, vp.panY - e.deltaY);
      }
      if (!useUIStore.getState().isInteracting) {
        useUIStore.getState().setIsInteracting(true);
      }
      if (wheelEndTimer !== null) clearTimeout(wheelEndTimer);
      wheelEndTimer = setTimeout(() => {
        wheelEndTimer = null;
        // Same check as finishPointer: don't clear if any other interaction
        // is still running (e.g. a paint stroke that started before the
        // wheel burst ended).
        const stillGesturing = gestureRef.current.active;
        const stillPanning = depsRef.current.pointerMode.kind === 'panning';
        const stillTool = toolPointerIdRef.current !== null;
        if (!stillGesturing && !stillPanning && !stillTool) {
          useUIStore.getState().setIsInteracting(false);
        }
      }, WHEEL_END_MS);
    };
    const onGestureStart = (e: Event) => {
      const el = containerFor(e);
      if (!el || !isSafariGestureEvent(e)) return;
      const rect = el.getBoundingClientRect();
      const vp = useEditorStore.getState().viewport;
      safariPinchStart = { zoom: vp.zoom, panX: vp.panX, panY: vp.panY };
      safariPinchAnchor = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      useUIStore.getState().setIsInteracting(true);
    };
    const onGestureChange = (e: Event) => {
      const el = containerRef.current;
      if (!el || !safariPinchStart || !safariPinchAnchor || !isSafariGestureEvent(e)) return;
      const rect = el.getBoundingClientRect();
      const next = zoomAtPoint(
        safariPinchStart,
        safariPinchStart.zoom * e.scale,
        safariPinchAnchor,
        rect,
        { x: e.clientX - rect.left, y: e.clientY - rect.top },
      );
      setZoom(next.zoom);
      setPan(next.panX, next.panY);
    };
    const onGestureEnd = () => {
      if (!safariPinchStart) return;
      safariPinchStart = null;
      safariPinchAnchor = null;
      const stillPanning = depsRef.current.pointerMode.kind === 'panning';
      const stillTool = toolPointerIdRef.current !== null;
      if (!gestureRef.current.active && !stillPanning && !stillTool && wheelEndTimer === null) {
        useUIStore.getState().setIsInteracting(false);
      }
    };

    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('gesturestart', onGestureStart);
    window.addEventListener('gesturechange', onGestureChange);
    window.addEventListener('gestureend', onGestureEnd);
    return () => {
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('gesturestart', onGestureStart);
      window.removeEventListener('gesturechange', onGestureChange);
      window.removeEventListener('gestureend', onGestureEnd);
      if (wheelEndTimer !== null) clearTimeout(wheelEndTimer);
    };
  }, [containerRef, setZoom, setPan]);

  return {};
}
