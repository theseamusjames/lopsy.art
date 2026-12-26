import type { MediaBrush } from '../media-brushes';

const brushPen: MediaBrush = {
  family: 'pen',
  order: 3,
  name: 'Brush Pen',
  tip: 'ink-brush-point',
  size: 46,
  hardness: 100,
  spacing: 2,
  scatter: 0,
  angle: 0,
  opacity: 100,
  isSmooth: true,
  isTurnedByStroke: true,
  speedSize: 70,
  speedSensitivity: 'low',
  dryOut: 56,
  pen: { lightestSize: 0, flatSize: 180, curve: 115 },
  // The tip is a height, and the texture even: its edge is as crisp at any size.
  texture: { picture: 'ink-even', blendMode: 'height', fill: 100, scale: 100 },
};

export default brushPen;
