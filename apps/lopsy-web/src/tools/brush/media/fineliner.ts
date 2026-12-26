import type { MediaBrush } from '../media-brushes';

const fineliner: MediaBrush = {
  family: 'pen',
  order: 1,
  name: 'Fineliner',
  tip: 'ink-point',
  size: 10.5,
  hardness: 100,
  spacing: 5,
  scatter: 0,
  angle: 0,
  opacity: 100,
  isSmooth: true,
  sizeJitter: 5,
  pooling: 30,
  pen: { lightestSize: 95 },
  // The tip is a height, and the texture even: a wetter place is a wider one.
  texture: { picture: 'ink-even', blendMode: 'height', fill: 78, scale: 100 },
};

export default fineliner;
