import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { PointCurveEditor, type CurvePoint, type PointCurveModel } from './PointCurveEditor';

const meta: Meta<typeof PointCurveEditor> = {
  component: PointCurveEditor,
};

export default meta;
type Story = StoryObj<typeof PointCurveEditor>;

const level = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);

/** Straight segments between points, ends fixed in x: enough model for a story. */
const LINEAR: PointCurveModel = {
  hit: (points, x, y) => {
    const i = points.findIndex((p) => Math.hypot(p.x - x, p.y - y) < 0.05);
    return i < 0 ? null : i;
  },
  add: (points, x, y) => {
    const point = { x, y: y ?? 0.5 };
    const next = [...points, point].sort((a, b) => a.x - b.x);
    return { points: next, index: next.indexOf(point) };
  },
  canAdd: (points) => points.length < 8,
  newPointX: () => 0.5,
  move: (points, index, x, y) => {
    const isEnd = index === 0 || index === points.length - 1;
    const lo = points[index - 1]?.x ?? 0;
    const hi = points[index + 1]?.x ?? 1;
    const nx = isEnd ? (points[index]?.x ?? 0) : Math.min(hi - 0.01, Math.max(lo + 0.01, x));
    return { points: points.map((p, i) => (i === index ? { x: nx, y: Math.min(1, Math.max(0, y)) } : p)), index };
  },
  canRemove: (points, index) => index > 0 && index < points.length - 1,
  remove: (points, index) => points.filter((_, i) => i !== index),
  keyMove: (points, index, key, isLarge) => {
    const p = points[index];
    const by = (isLarge ? 10 : 1) / 255;
    if (!p) return null;
    if (key === 'ArrowUp') return LINEAR.move(points, index, p.x, p.y + by);
    if (key === 'ArrowDown') return LINEAR.move(points, index, p.x, p.y - by);
    return null;
  },
  path: (points, w, h) => points.map((p, i) => `${i ? 'L' : 'M'}${p.x * w},${(1 - p.y) * h}`).join(''),
  pointName: (i, n) => (i === 0 ? 'Black point' : i === n - 1 ? 'White point' : `Point ${i}`),
  value: (p) => ({ now: level(p.y), min: 0, max: 255, text: `input ${level(p.x)}, output ${level(p.y)}` }),
  describe: (points) => `${points.length} points`,
  keyHint: 'Up and down arrows change the output; Shift moves ten levels. Delete removes the point.',
};

function Demo({ reference, height, withReadout }: { readonly reference: 'diagonal' | 'middle'; readonly height: number; readonly withReadout: boolean }) {
  const [points, setPoints] = useState<CurvePoint[]>(
    reference === 'diagonal'
      ? [
          { x: 0, y: 0 },
          { x: 0.3, y: 0.22 },
          { x: 0.7, y: 0.8 },
          { x: 1, y: 1 },
        ]
      : [
          { x: 0, y: 0.5 },
          { x: 0.4, y: 0.7 },
          { x: 1, y: 0.5 },
        ],
  );
  return (
    <div style={{ width: 260 }}>
      <PointCurveEditor
        label="Curve"
        points={points}
        model={LINEAR}
        height={height}
        reference={reference}
        readout={withReadout ? (p) => `${level(p.x)} · ${level(p.y)}` : undefined}
        onChange={setPoints}
        onCommit={setPoints}
      />
    </div>
  );
}

export const ToneCurve: Story = { render: () => <Demo reference="diagonal" height={200} withReadout={false} /> };

/** A wider box, the middle line as the reference, and the point in hand read out beside Add point. */
export const AroundTheMiddle: Story = { render: () => <Demo reference="middle" height={140} withReadout /> };
