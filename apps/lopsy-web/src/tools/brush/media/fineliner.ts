import type { MediaBrush } from '../media-brushes';

const fineliner: MediaBrush = {
  family: 'pen',
  order: 1,
  name: 'Fineliner',
  tip: 'ink-point',
  size: 4.8,
  hardness: 100,
  spacing: 6,
  scatter: 0,
  angle: 0,
  opacity: 100,
  isSmooth: true,
  fineLines: true,
  sizeJitter: 5,
  pooling: 45,
  pen: { lightestSize: 95, mousePressure: 60 },
  // The tip is a height, and the texture even: where ink gathers, more of the point marks.
  texture: { picture: 'ink-even', blendMode: 'height', fill: 78, softness: 7, scale: 100 },
};

export default fineliner;
