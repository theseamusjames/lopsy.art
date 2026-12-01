import { useRef, type PointerEvent, type ReactNode } from 'react';
import type { BrushStrokeShape, Spot, SpotFields } from '@lopsy/photos-core/library/recipe';
import { sourceToDoc, type AreaFrame, type Point } from '../../engine/areas';
import { longEdge, shapePoints, spotToDoc } from '../../engine/spots';
import { movedSpot, spotFields } from '../spot-edit';
import styles from './SpotHandles.module.css';

export interface SpotHandlesProps {
  /** The photo's spots, in the order they lie. */
  readonly spots: readonly Spot[];
  readonly selectedId: string | null;
  readonly frame: AreaFrame;
  /** Where the document is on the stage, in CSS pixels, and its width in document pixels. */
  readonly box: { readonly left: number; readonly top: number; readonly width: number; readonly height: number };
  readonly docWidth: number;
  /** The stroke being painted for a new spot, if any. */
  readonly painted: BrushStrokeShape | null;
  readonly onSelect: (id: string) => void;
  /** While dragging. */
  readonly onDraft: (id: string, spot: SpotFields) => void;
  /** Once, on release, when the drag moved something. */
  readonly onCommit: (id: string, spot: SpotFields, label: string) => void;
}

interface Drag {
  readonly pointerId: number;
  readonly id: string;
  readonly which: 'target' | 'source';
  readonly from: Point;
  readonly start: SpotFields;
  moved: SpotFields | null;
}

/**
 * Every spot fix over the photo while Spot fixes is open: where it fixes
 * (a solid outline) and where its source is (a dashed one), joined by a
 * line, the selected one brighter. A press on either outline selects the
 * spot, and a drag moves that end of it: the target with its source left
 * where it is, or the source alone. Drawn only on the stage, never in an
 * export or a preview. The outlines are for the pointer: the Spot fixes
 * panel's fields do the same by keyboard, so they stay out of the
 * accessibility tree.
 */
export function SpotHandles({ spots, selectedId, frame, box, docWidth, painted, onSelect, onDraft, onCommit }: SpotHandlesProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const k = docWidth > 0 ? box.width / docWidth : 1;
  const toScreen = (p: Point): Point => ({ x: box.left + p.x * k, y: box.top + p.y * k });

  const toDoc = (clientX: number, clientY: number): Point => {
    const rect = svgRef.current?.getBoundingClientRect();
    return { x: (clientX - (rect?.left ?? 0) - box.left) / k, y: (clientY - (rect?.top ?? 0) - box.top) / k };
  };

  const begin = (spot: Spot, which: 'target' | 'source') => (e: PointerEvent<SVGElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    if (spot.id !== selectedId) onSelect(spot.id);
    drag.current = { pointerId: e.pointerId, id: spot.id, which, from: toDoc(e.clientX, e.clientY), start: spotFields(spot), moved: null };
  };

  const handleMove = (e: PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const at = toDoc(e.clientX, e.clientY);
    d.moved = movedSpot(d.start, frame, d.which, { x: at.x - d.from.x, y: at.y - d.from.y });
    onDraft(d.id, d.moved);
  };

  const handleUp = (e: PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    drag.current = null;
    if (d.moved && e.type !== 'pointercancel') onCommit(d.id, d.moved, d.which === 'source' ? 'Spot fix: move source' : 'Spot fix: move');
  };

  const outline = (points: readonly Point[], radius: number, className: string | undefined, onDown?: (e: PointerEvent<SVGElement>) => void): ReactNode => {
    const screen = points.map(toScreen);
    const first = screen[0] ?? { x: 0, y: 0 };
    if (screen.length === 1) return <circle className={className} cx={first.x} cy={first.y} r={radius} onPointerDown={onDown} />;
    return (
      <polyline
        className={`${className ?? ''} ${styles.band ?? ''}`}
        points={screen.map((p) => `${p.x},${p.y}`).join(' ')}
        style={{ strokeWidth: 2 * radius }}
        onPointerDown={onDown}
      />
    );
  };

  const paintedShape = painted && painted.p.length >= 2 ? shapePoints({ kind: 'brush', p: painted.p, r: painted.s }).map((p) => sourceToDoc(p, frame)) : null;

  return (
    <svg
      ref={svgRef}
      className={styles.handles}
      aria-hidden="true"
      data-testid="spot-handles"
      onPointerMove={handleMove}
      onPointerUp={handleUp}
      onPointerCancel={handleUp}
    >
      {spots.map((spot) => {
        const doc = spotToDoc(spot, frame);
        const radius = doc.radius * k;
        const anchor = toScreen(doc.points[0] ?? { x: 0, y: 0 });
        const sourcePoints = doc.points.map((p) => ({ x: p.x + doc.offset.x, y: p.y + doc.offset.y }));
        const source = toScreen(sourcePoints[0] ?? { x: 0, y: 0 });
        const isSelected = spot.id === selectedId;
        return (
          <g key={spot.id} data-spot-id={spot.id} data-selected={isSelected || undefined} className={isSelected ? styles.selected : styles.spot}>
            <line className={styles.link} x1={anchor.x} y1={anchor.y} x2={source.x} y2={source.y} />
            {outline(sourcePoints, radius, styles.source, begin(spot, 'source'))}
            {outline(doc.points, radius, styles.target, begin(spot, 'target'))}
            <circle className={styles.pin} cx={anchor.x} cy={anchor.y} r={isSelected ? 4 : 3} />
          </g>
        );
      })}
      {paintedShape && outline(paintedShape, (painted?.s ?? 0) * longEdge(frame) * k, styles.painting)}
    </svg>
  );
}
