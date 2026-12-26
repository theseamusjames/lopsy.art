import type { MediaBrush } from '../media-brushes';

const brushPen: MediaBrush = {
  family: 'pen',
  order: 3,
  name: 'Brush Pen',
  tip: 'ink-brush-point',
  size: 44,
  hardness: 100,
  spacing: 2,
  scatter: 0,
  angle: 0,
  opacity: 100,
  isTurnedByStroke: true,
  speedSize: 45,
  speedSensitivity: 'low',
  pen: { lightestSize: 0, flatSize: 180 },
  // Not the paper's: a stroke starts wet, and streaks when it is long.
  texture: { picture: 'ink-brush-pen-flow', blendMode: 'height', fill: 100, scale: 300 },
};

export default brushPen;
