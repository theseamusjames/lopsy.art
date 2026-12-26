import type { MediaBrush } from '../media-brushes';

const dipPen: MediaBrush = {
  family: 'pen',
  order: 2,
  name: 'Dip Pen',
  tip: 'ink-split-nib',
  size: 19,
  hardness: 100,
  spacing: 3,
  scatter: 0,
  angle: 14,
  opacity: 100,
  sizeJitter: 16,
  speedSize: 50,
  speedSensitivity: 'med',
  pen: { lightestSize: 50, lightestOpacity: 43 },
  // The tip is a height, and the texture even: pressing lowers the cut, so the line opens from a hair.
  texture: { picture: 'ink-even', blendMode: 'height', fill: 100, scale: 100 },
};

export default dipPen;
