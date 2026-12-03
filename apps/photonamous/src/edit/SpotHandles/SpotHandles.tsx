import { useRef, type PointerEvent, type ReactNode } from 'react';
import { clientToDoc, docScale, docToStage, type ClientOrigin, type StageGeometry } from '../stage-point';
import { usePointerDrag } from '../use-pointer-drag';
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
  /** Where the document is on the stage, and its size in document pixels. */
  readonly geometry: StageGeometry;
  /** The stroke being painted for a new spot, if any. */
  readonly painted: BrushStrokeShape | null;
  readonly onSelect: (id: string) => void;
  /** While dragging, at most once a frame. */
  readonly onDraft: (id: string, spot: SpotFields) => void;
  /** Once, on release, when the drag moved something. */
  readonly onCommit: (id: string, spot: SpotFields, label: string) => void;
  /** A drag that moved something was taken away before its release: put the spot back. */
  readonly onCancel: () => void;
}

interface Drag {
  /** Where the outlines' surface is in the window, read once at the press. */
  readonly origin: ClientOrigin;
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
export function SpotHandles({ spots, selectedId, frame, geometry: stage, painted, onSelect, onDraft, onCommit, onCancel }: SpotHandlesProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const k = docScale(stage);
  const toScreen = (p: Point): Point => docToStage(p, stage);

  const drag = usePointerDrag<Drag>({
    onMove: (d, at) => {
      const to = clientToDoc(at.clientX, at.clientY, d.origin, stage);
      d.moved = movedSpot(d.start, frame, d.which, { x: to.x - d.from.x, y: to.y - d.from.y });
      onDraft(d.id, d.moved);
    },
    onEnd: (d) => {
      if (d.moved) onCommit(d.id, d.moved, d.which === 'source' ? 'Spot fix: move source' : 'Spot fix: move');
    },
    onCancel: (d) => {
      if (d.moved) onCancel();
    },
    coalesce: true,
  });

  const begin = (spot: Spot, which: 'target' | 'source') => (e: PointerEvent<SVGElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const origin = svgRef.current?.getBoundingClientRect() ?? { left: 0, top: 0 };
    if (!drag.start(e, { origin, id: spot.id, which, from: clientToDoc(e.clientX, e.clientY, origin, stage), start: spotFields(spot), moved: null })) return;
    if (spot.id !== selectedId) onSelect(spot.id);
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
      {...drag.handlers}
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
