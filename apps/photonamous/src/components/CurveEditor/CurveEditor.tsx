import { useMemo } from 'react';
import { PointCurveEditor, type PointCurveModel } from '@lopsy/ui/PointCurveEditor';
import { normalizePoints, type CurvePoint } from '@lopsy/engine-web/curves';
import { addPoint, curvePath, describeCurve, hitPoint, keyMovePoint, movePoint, newPointX, pointName, removePoint, toLevel } from './curve-editor-math';

export interface CurveEditorProps {
  readonly label: string;
  readonly points: readonly CurvePoint[];
  /** The line colour (a CSS colour or custom property). */
  readonly color: string;
  readonly isDisabled?: boolean;
  /** Every change while dragging, or while a key is held. */
  readonly onChange: (points: CurvePoint[]) => void;
  /** Once per gesture: release, a key let go, an added or a removed point. */
  readonly onCommit: (points: CurvePoint[]) => void;
  /** A drag ended without a release: drop the draft (see `PointCurveEditor`). Without it the change is committed. */
  readonly onCancel?: () => void;
}

const SIZE = 200;

/** A tone curve, black to white: its end points move only up and down; the keys move a level at a time. */
const TONE_CURVE: PointCurveModel = {
  hit: (points, x, y) => hitPoint(points, x, y),
  add: (points, x) => addPoint(points, x),
  canAdd: (points) => addPoint(points, newPointX(points)).points.length > points.length,
  newPointX,
  move: (points, index, x, y) => ({ points: movePoint(points, index, x, y), index }),
  canRemove: (points, index) => index > 0 && index < points.length - 1,
  remove: removePoint,
  keyMove: (points, index, key, isLarge) => {
    const next = keyMovePoint(points, index, key, isLarge);
    return next ? { points: next, index } : null;
  },
  path: (points, width) => curvePath(points, width),
  pointName,
  value: (p) => ({ now: toLevel(p.y), min: 0, max: 255, text: `input ${toLevel(p.x)}, output ${toLevel(p.y)}` }),
  describe: describeCurve,
  keyHint: 'Up and down arrows change the output, left and right the input; Shift moves ten levels. Delete removes the point.',
};

/**
 * A point curve: press on the line to add a point, drag a point to move
 * it, double-click a point to remove it. The end points move only up and
 * down. Each point is also a slider for the keyboard: up and down set its
 * output, left and right its input, Delete removes it; Add point adds one.
 */
export function CurveEditor({ label, points, color, isDisabled = false, onChange, onCommit, onCancel }: CurveEditorProps) {
  const curve = useMemo(() => normalizePoints(points), [points]);
  return (
    <PointCurveEditor
      label={label}
      points={curve}
      model={TONE_CURVE}
      width={SIZE}
      height={SIZE}
      color={color}
      isDisabled={isDisabled}
      onChange={onChange}
      onCommit={onCommit}
      onCancel={onCancel}
    />
  );
}
