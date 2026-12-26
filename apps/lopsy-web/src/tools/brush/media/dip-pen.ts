import type { MediaBrush } from '../media-brushes';

const dipPen: MediaBrush = {
  family: 'pen',
  order: 2,
  name: 'Dip Pen',
  tip: 'ink-split-nib',
  size: 22,
  hardness: 100,
  spacing: 2,
  scatter: 0,
  angle: 0,
  opacity: 100,
  isSmooth: true,
  sizeJitter: 12,
  speedSize: 40,
  speedSensitivity: 'med',
  pooling: 15,
  pen: { lightestSize: 50, lightestOpacity: 60, curve: 110, mousePressure: 50, mouseSpeed: 60, mouseTaper: 60 },
  // The tip is a height, and the texture even: how far the pen is pressed is how much of it marks.
  texture: { picture: 'ink-even', blendMode: 'height', fill: 100, softness: 6, scale: 100 },
};

export default dipPen;
