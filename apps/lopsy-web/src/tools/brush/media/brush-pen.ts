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
  fineLines: true,
  tipVariation: 50,
  sizeJitter: 16,
  speedSize: 30,
  speedSensitivity: 'low',
  dryOut: 34,
  pen: { lightestSize: 35, lightestOpacity: 62, curve: 115, isPointed: true, mousePressure: 45, mouseSpeed: 70, mouseTaper: 100, mouseTaperLength: 130 },
  // The tip is a height, and the texture even: how far the pen is pressed is how much of it marks.
  texture: { picture: 'ink-even', blendMode: 'height', fill: 100, softness: 4, scale: 100 },
};

export default brushPen;
