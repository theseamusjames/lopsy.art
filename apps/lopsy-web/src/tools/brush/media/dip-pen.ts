import type { MediaBrush } from '../media-brushes';

const dipPen: MediaBrush = {
  family: 'pen',
  order: 2,
  name: 'Dip Pen',
  tip: 'ink-split-nib',
  size: 18,
  hardness: 100,
  spacing: 3,
  scatter: 0,
  angle: 14,
  opacity: 100,
  isSmooth: true,
  sizeJitter: 14,
  speedSize: 80,
  speedSensitivity: 'med',
  pooling: 20,
  pen: { lightestSize: 50, lightestOpacity: 54, curve: 90 },
  // The tip is a height, and the texture even: pressing lowers the cut, so the line opens from a hair.
  texture: { picture: 'ink-even', blendMode: 'height', fill: 100, scale: 100 },
};

export default dipPen;
