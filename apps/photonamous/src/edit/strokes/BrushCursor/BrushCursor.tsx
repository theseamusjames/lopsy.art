import { useEffect, useRef, type CSSProperties, type RefObject } from 'react';
import styles from './BrushCursor.module.css';

export interface BrushCursorProps {
  /** The element the cursor is drawn in (positioned), whose pointer moves it. */
  readonly areaRef: RefObject<HTMLElement | null>;
  /** The element painted on: over anything else the cursor hides. */
  readonly paintRef: RefObject<Element | null>;
  /** The radius the brush paints at, in CSS pixels. */
  readonly radius: number;
  /** How much of the radius fades out, 0..100: the dashed ring is where it starts. */
  readonly feather: number;
  /** Where it shows whatever the pointer does (while Size or Feather is set), in CSS pixels of the area; null to follow the pointer. */
  readonly previewAt?: { readonly x: number; readonly y: number } | null;
}

/** Below this radius in CSS pixels the inner ring is left out: it would sit on the cross. */
const INNER_MIN = 4;

/**
 * The ring of a brush at the size it paints: the outer ring is the
 * radius, the dashed inner ring where the feather starts, with a small
 * cross at the centre. Drawn twice, dark under light, so it shows on any
 * picture. It follows a mouse or a pen over the element painted on (a
 * finger is its own cursor) and never takes the pointer: it is decoration,
 * hidden from assistive technology.
 */
export function BrushCursor({ areaRef, paintRef, radius, feather, previewAt = null }: BrushCursorProps) {
  const ref = useRef<SVGSVGElement>(null);
  const isPreview = previewAt !== null;

  useEffect(() => {
    const area = areaRef.current;
    const cursor = ref.current;
    if (!area || !cursor || isPreview) return;
    // The ring follows the pointer once a frame: one read of the area's place and one write, not one per event.
    let at: { readonly x: number; readonly y: number; readonly isShown: boolean } | null = null;
    let frame: number | null = null;
    const draw = () => {
      frame = null;
      if (!at) return;
      cursor.toggleAttribute('data-shown', at.isShown);
      if (!at.isShown) return;
      const rect = area.getBoundingClientRect();
      cursor.style.setProperty('--cursor-x', `${at.x - rect.left}px`);
      cursor.style.setProperty('--cursor-y', `${at.y - rect.top}px`);
    };
    const place = (e: PointerEvent) => {
      // While a stroke is drawn the area holds the pointer, and is the target.
      at = { x: e.clientX, y: e.clientY, isShown: e.pointerType !== 'touch' && (e.target === paintRef.current || e.target === area) };
      frame ??= requestAnimationFrame(draw);
    };
    const hide = () => {
      at = null;
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      cursor.removeAttribute('data-shown');
    };
    area.addEventListener('pointermove', place);
    area.addEventListener('pointerdown', place);
    area.addEventListener('pointerleave', hide);
    return () => {
      area.removeEventListener('pointermove', place);
      area.removeEventListener('pointerdown', place);
      area.removeEventListener('pointerleave', hide);
      hide();
    };
  }, [areaRef, paintRef, isPreview]);

  const inner = radius * (1 - Math.min(100, Math.max(0, feather)) / 100);
  const fixed = previewAt ? ({ '--cursor-x': `${previewAt.x}px`, '--cursor-y': `${previewAt.y}px` } as CSSProperties) : undefined;
  const r = Math.max(0.5, radius);
  return (
    <svg ref={ref} className={styles.cursor} style={fixed} data-preview={isPreview ? '' : undefined} data-testid="brush-cursor" data-radius={radius} aria-hidden>
      <circle className={styles.under} r={r} />
      <circle className={styles.over} r={r} />
      {feather > 0 && inner >= INNER_MIN && (
        <>
          <circle className={styles.under} r={inner} />
          <circle className={`${styles.over} ${styles.dashed}`} r={inner} />
        </>
      )}
      <path className={styles.under} d="M -3 0 H 3 M 0 -3 V 3" />
      <path className={styles.over} d="M -3 0 H 3 M 0 -3 V 3" />
    </svg>
  );
}
