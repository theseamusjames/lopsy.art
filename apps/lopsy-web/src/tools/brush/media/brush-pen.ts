import type { MediaBrush } from '../media-brushes';

const brushPen: MediaBrush = {
  family: 'pen',
  order: 3,
  name: 'Brush Pen',
  tip: 'ink-brush-point',
  size: 40,
  hardness: 100,
  spacing: 3,
  scatter: 0,
  angle: 45,
  opacity: 100,
  sizeJitter: 12,
  speedSize: 80,
  speedSensitivity: 'low',
  // A firm heart, so that the thinnest line holds.
  subBrushes: [{ tip: null, sizeRatio: 0.4, hardness: 90, opacityRatio: 1, angleOffset: 0, sizeJitter: 0, angleJitter: 0, opacityJitter: 0 }],
  pen: { lightestSize: 0 },
};

export default brushPen;
