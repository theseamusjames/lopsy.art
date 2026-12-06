import { memo, useCallback, useRef, type PointerEvent, type ReactNode } from 'react';
import { clientToDoc, docScale, docToStage, type ClientOrigin, type StageGeometry } from '../stage-point';
import { usePointerDrag } from '@lopsy/ui/hooks/use-pointer-drag';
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
 * The selected spot fix over the photo while Spot fixes is open: where it
 * fixes (a solid outline) and where its source is (a dashed one), joined
 * by a line. The other spots draw nothing, but a press where one of them
 * lies still selects it. A press on either outline selects the spot, and
 * a drag moves that end of it: the target with its source left where it
 * is, or the source alone. Drawn only on the stage, never in an
 * export or a preview. The outlines are for the pointer: the Spot fixes
 * panel's fields do the same by keyboard, so they stay out of the
 * accessibility tree.
 */
export function SpotHandles({ spots, selectedId, frame, geometry: stage, painted, onSelect, onDraft, onCommit, onCancel }: SpotHandlesProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const k = docScale(stage);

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

  const begin = (spot: Spot, which: 'target' | 'source', e: PointerEvent<SVGElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const origin = svgRef.current?.getBoundingClientRect() ?? { left: 0, top: 0 };
    if (!drag.start(e, { origin, id: spot.id, which, from: clientToDoc(e.clientX, e.clientY, origin, stage), start: spotFields(spot), moved: null })) return;
    if (spot.id !== selectedId) onSelect(spot.id);
  };
  // One handler for every spot's marks, the same each render, so a spot that did not change is not drawn again.
  const beginNow = useRef(begin);
  beginNow.current = begin;
  const onPress = useCallback<PressSpot>((spot, which, e) => beginNow.current(spot, which, e), []);

  const paintedShape = painted && painted.p.length >= 2 ? shapePoints({ kind: 'brush', p: painted.p, r: painted.s }).map((p) => sourceToDoc(p, frame)) : null;

  return (
    <svg
      ref={svgRef}
      className={styles.handles}
      aria-hidden="true"
      data-testid="spot-handles"
      {...drag.handlers}
    >
      {spots.map((spot) => (
        <SpotMarks key={spot.id} spot={spot} isSelected={spot.id === selectedId} frame={frame} stage={stage} onPress={onPress} />
      ))}
      {paintedShape && outline(paintedShape, (painted?.s ?? 0) * longEdge(frame) * k, styles.painting, stage)}
    </svg>
  );
}

type PressSpot = (spot: Spot, which: 'target' | 'source', e: PointerEvent<SVGElement>) => void;

function outline(points: readonly Point[], radius: number, className: string | undefined, stage: StageGeometry, onDown?: (e: PointerEvent<SVGElement>) => void): ReactNode {
  const screen = points.map((p) => docToStage(p, stage));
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
}

/** One spot's outlines, link and pin: drawn again only when the spot, its selection, the frame or the view changed. */
const SpotMarks = memo(function SpotMarks({
  spot,
  isSelected,
  frame,
  stage,
  onPress,
}: {
  readonly spot: Spot;
  readonly isSelected: boolean;
  readonly frame: AreaFrame;
  readonly stage: StageGeometry;
  readonly onPress: PressSpot;
}) {
  const doc = spotToDoc(spot, frame);
  const radius = doc.radius * docScale(stage);
  const anchor = docToStage(doc.points[0] ?? { x: 0, y: 0 }, stage);
  const sourcePoints = doc.points.map((p) => ({ x: p.x + doc.offset.x, y: p.y + doc.offset.y }));
  const source = docToStage(sourcePoints[0] ?? { x: 0, y: 0 }, stage);
  return (
    <g data-spot-id={spot.id} data-selected={isSelected || undefined} className={isSelected ? styles.selected : styles.spot}>
      <line className={styles.link} x1={anchor.x} y1={anchor.y} x2={source.x} y2={source.y} />
      {outline(sourcePoints, radius, styles.source, stage, (e) => onPress(spot, 'source', e))}
      {outline(doc.points, radius, styles.target, stage, (e) => onPress(spot, 'target', e))}
      <circle className={styles.pin} cx={anchor.x} cy={anchor.y} r={isSelected ? 4 : 3} />
    </g>
  );
});
