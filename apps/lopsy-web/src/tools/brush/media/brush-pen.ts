import type { MediaBrush } from '../media-brushes';

const brushPen: MediaBrush = {
  family: 'pen',
  order: 3,
  name: 'Brush Pen',
  tip: 'ink-brush-point',
  size: 124,
  hardness: 100,
  spacing: 1,
  scatter: 0,
  angle: 0,
  opacity: 100,
  isSmooth: true,
  isTurnedByStroke: true,
  tipVariation: 35,
  speedSize: 35,
  speedSensitivity: 'low',
  dryOut: 18,
  pen: { lightestSize: 35, lightestOpacity: 62, curve: 115, mousePressure: 55, mouseSpeed: 60, mouseTaper: 90 },
  // The tip is a height, and the texture even: how far the pen is pressed is how much of it marks.
  texture: { picture: 'ink-even', blendMode: 'height', fill: 100, softness: 5, scale: 100 },
};

export default brushPen;
