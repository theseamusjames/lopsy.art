import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { parseItem, type ItemId } from '../../library/items';
import { useLibrarySelector, usePreviewUrl } from '../../app/hooks';
import { useSignInState } from '../../app/reconnect';
import { SignInPrompt } from '../SignInPrompt/SignInPrompt';
import { keyZoomStep, pictureAt, scaleOf, span, wheelZoom, zoomTo, type BoxPoint, type PicturePoint, type Size, type ZoomPoint } from './preview-zoom';
import styles from './Preview.module.css';

export type { ZoomPoint } from './preview-zoom';

interface PreviewProps {
  /** A grid item: an asset id (its primary version) or `assetId#versionId`. */
  itemId: ItemId;
  /** null: fit to the box. A point: the preview at its own size (or the point's scale), looking at that point. */
  zoom?: ZoomPoint | null;
  /**
   * Makes the photo zoomable. A click looks closer at the clicked point
   * and fits again; the wheel, a pinch (on a trackpad or with two fingers)
   * and + and − zoom by degrees, as in the editor; moving a mouse over a
   * zoomed photo looks around it, and so does dragging a finger.
   */
  onZoom?: (zoom: ZoomPoint | null) => void;
  /**
   * The photo has its view to itself (Single view, Full screen): two
   * fingers pinch it from the start. Elsewhere a finger on a fitted photo
   * scrolls the page, and the pinch and the drag are the zoomed photo's.
   */
  isAlone?: boolean;
}

/** How far a finger moves before its press is a drag and not a tap. */
const DRAG_SLOP = 6;

const PAN_STEP = 0.1;

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

/** Keyboard zoom: Enter or Space looks closer at the middle and fits again; while zoomed, the arrows pan and Escape fits. */
function keyZoom(key: string, zoom: ZoomPoint | null): ZoomPoint | null | undefined {
  if (key === 'Enter' || key === ' ') return zoom ? null : { x: 0.5, y: 0.5 };
  if (!zoom) return undefined;
  switch (key) {
    case 'Escape':
      return null;
    case 'ArrowLeft':
      return { ...zoom, x: clamp01(zoom.x - PAN_STEP) };
    case 'ArrowRight':
      return { ...zoom, x: clamp01(zoom.x + PAN_STEP) };
    case 'ArrowUp':
      return { ...zoom, y: clamp01(zoom.y - PAN_STEP) };
    case 'ArrowDown':
      return { ...zoom, y: clamp01(zoom.y + PAN_STEP) };
    default:
      return undefined;
  }
}

function pointIn(e: MouseEvent<HTMLElement>): ZoomPoint {
  const r = e.currentTarget.getBoundingClientRect();
  return {
    x: Math.min(1, Math.max(0, (e.clientX - r.left) / Math.max(1, r.width))),
    y: Math.min(1, Math.max(0, (e.clientY - r.top) / Math.max(1, r.height))),
  };
}

/** A photo's 2048 px preview, fit to its box or zoomed; the grid thumbnail stands in while it loads. */
export function Preview({ itemId, zoom = null, onZoom, isAlone = false }: PreviewProps) {
  const { assetId, versionId } = parseItem(itemId);
  const asset = useLibrarySelector((v) => v.assets.get(assetId));
  const version = useLibrarySelector((v) => (asset ? v.versions.get(versionId ?? asset.primaryVersionId) : undefined));
  const thumb = usePreviewUrl(version?.thumb ?? null, 'thumb');
  const screen = usePreviewUrl(version?.screen ?? null, 'screen');
  const url = screen ?? thumb;
  // The full-size picture waits for sign-in (it loads by itself once reconnected): say so here, where it is missing.
  const signIn = useSignInState();
  const waitsForSignIn = signIn === 'needed' && version?.screen != null && screen === null;
  const name = asset?.title || asset?.fileName || '';
  // Until the photo has loaded there is nothing to look closer at.
  const zoomable = onZoom !== undefined && url !== null;

  const boxRef = useRef<HTMLDivElement>(null);
  // The picture's own size, known once it has loaded: zooming by degrees is worked out from it.
  const [loaded, setLoaded] = useState<(Size & { readonly url: string }) | null>(null);
  const natural: Size | null = loaded && loaded.url === url ? loaded : null;
  const live = useRef({ zoom, onZoom, natural });
  live.current = { zoom, onZoom, natural };

  /** The box as it is now, and a pointer's place in it. */
  const boxNow = (): DOMRect | null => boxRef.current?.getBoundingClientRect() ?? null;
  const placeIn = (box: DOMRect, at: { readonly x: number; readonly y: number }): BoxPoint => ({ x: at.x - box.left, y: at.y - box.top });

  // The wheel, and a trackpad's pinch (the wheel with Ctrl): closer or further about the pointer, as in the editor.
  // Listened to directly: React's wheel listener is passive, and the page must not scroll or zoom in its place.
  useEffect(() => {
    const el = boxRef.current;
    if (!el || !zoomable) return;
    const onWheel = (e: WheelEvent) => {
      const now = live.current;
      if (!now.onZoom || !now.natural) return;
      e.preventDefault();
      const box = el.getBoundingClientRect();
      now.onZoom(wheelZoom(now.zoom, e.deltaY, e.ctrlKey || e.metaKey, { x: e.clientX - box.left, y: e.clientY - box.top }, now.natural, box));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomable]);

  // Fingers (and a pen) on the photo. One on a zoomed photo drags it; two pinch it, the part between them staying between them.
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ readonly kind: 'drag' | 'pinch'; readonly part: PicturePoint; readonly scale: number; readonly distance: number; readonly from: BoxPoint } | null>(null);
  /** The press became a drag or a pinch: the click that ends it is not a tap. */
  const wasGesture = useRef(false);
  /** Starts again from the fingers that are down: after one lands or lifts, the rest carry on from where they are. */
  const anchor = () => {
    const box = boxNow();
    const now = live.current;
    const down = [...fingers.current.values()];
    const [first, second] = down;
    if (!box || !now.natural || !first) {
      gesture.current = null;
      return;
    }
    if (second) {
      const between = span(placeIn(box, first), placeIn(box, second));
      gesture.current = { kind: 'pinch', part: pictureAt(now.zoom, between.middle, now.natural, box), scale: scaleOf(now.zoom, now.natural, box), distance: Math.max(1, between.distance), from: between.middle };
      wasGesture.current = true;
    } else if (now.zoom) {
      const at = placeIn(box, first);
      gesture.current = { kind: 'drag', part: pictureAt(now.zoom, at, now.natural, box), scale: scaleOf(now.zoom, now.natural, box), distance: 0, from: at };
    } else {
      gesture.current = null;
    }
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    // A mouse clicks to zoom and moves to look around; it has no drag here.
    if (e.pointerType === 'mouse') return;
    if (fingers.current.size === 0) wasGesture.current = false;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    e.currentTarget.setPointerCapture?.(e.pointerId);
    anchor();
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const now = live.current;
    if (!now.onZoom) return;
    if (e.pointerType === 'mouse') {
      // Moving a mouse over a zoomed photo looks around it: the pointer's place in the box is the place in the photo.
      if (now.zoom) now.onZoom({ ...now.zoom, ...pointIn(e) });
      return;
    }
    if (!fingers.current.has(e.pointerId)) return;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    const box = boxNow();
    const [first, second] = [...fingers.current.values()];
    if (!g || !box || !now.natural || !first) return;
    if (g.kind === 'pinch' && second) {
      const between = span(placeIn(box, first), placeIn(box, second));
      now.onZoom(zoomTo((g.scale * between.distance) / g.distance, g.part, between.middle, now.natural, box));
    } else if (g.kind === 'drag') {
      const at = placeIn(box, first);
      if (!wasGesture.current && Math.hypot(at.x - g.from.x, at.y - g.from.y) < DRAG_SLOP) return;
      wasGesture.current = true;
      now.onZoom(zoomTo(g.scale, g.part, at, now.natural, box));
    }
  };
  const onPointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    if (!fingers.current.delete(e.pointerId)) return;
    anchor();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!onZoom || e.altKey || e.ctrlKey || e.metaKey) return;
    // + and − zoom by degrees, as the wheel does (+ is Shift and = on most keyboards).
    const isCloser = e.key === '+' || e.key === '=';
    if (isCloser || e.key === '-' || e.key === '_') {
      const box = boxNow();
      if (!box || !natural) return;
      e.preventDefault();
      onZoom(keyZoomStep(zoom, isCloser, natural, box));
      return;
    }
    if (e.shiftKey) return;
    const next = keyZoom(e.key, zoom);
    if (next === undefined) return;
    e.preventDefault();
    onZoom(next);
  };

  // Zoomed, the picture is drawn at a size of its own and placed by where the zoom looks (Preview.module.css);
  // until its size is known it is at its own size, placed the way an image places itself.
  const scale = zoom ? zoom.scale ?? 1 : 1;
  const zoomStyle = !zoom
    ? undefined
    : natural
      ? ({ '--zoom-w': `${natural.width * scale}px`, '--zoom-h': `${natural.height * scale}px`, '--zoom-x': zoom.x, '--zoom-y': zoom.y } as React.CSSProperties)
      : ({ '--zoom-x': `${zoom.x * 100}%`, '--zoom-y': `${zoom.y * 100}%` } as React.CSSProperties);
  const classes = [styles.box, zoomable ? styles.zoomable : '', zoomable && isAlone ? styles.alone : '', zoom ? (natural ? styles.zoomed : styles.zoomedPlain) : ''].filter(Boolean).join(' ');

  return (
    <div
      ref={boxRef}
      className={classes}
      style={zoomStyle}
      data-zoomed={zoom ? true : undefined}
      onClick={
        zoomable
          ? (e) => {
              // The end of a drag or a pinch is not a tap.
              if (wasGesture.current) {
                wasGesture.current = false;
                return;
              }
              onZoom(zoom ? null : pointIn(e));
            }
          : undefined
      }
      onPointerDown={zoomable ? onPointerDown : undefined}
      onPointerMove={zoomable ? onPointerMove : undefined}
      onPointerUp={zoomable ? onPointerEnd : undefined}
      onPointerCancel={zoomable ? onPointerEnd : undefined}
      onKeyDown={zoomable ? onKeyDown : undefined}
      // Zoomable, the photo is a toggle button named after it; the image is its text alternative otherwise.
      role={zoomable ? 'button' : undefined}
      tabIndex={zoomable ? 0 : undefined}
      aria-pressed={zoomable ? zoom !== null : undefined}
      aria-label={zoomable ? `Look closer at ${name}` : undefined}
      // No tooltip while zoomed in: the pointer is then moving over the photo to look around it, and a tooltip sits on what is being looked at.
      title={zoomable && !zoom ? 'Click to look closer' : undefined}
    >
      {url ? (
        <img
          className={styles.image}
          src={url}
          alt={name}
          draggable={false}
          data-loading={screen === null}
          onLoad={(e) => setLoaded({ url, width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })}
        />
      ) : (
        <p className={styles.loading}>Loading…</p>
      )}
      {waitsForSignIn && (
        <div className={styles.signIn} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          <SignInPrompt sentence="Reconnect Google Drive to load this photo at full size." />
        </div>
      )}
    </div>
  );
}
