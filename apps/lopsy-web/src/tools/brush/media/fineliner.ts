import type { MediaBrush } from '../media-brushes';

const fineliner: MediaBrush = {
  family: 'pen',
  order: 1,
  name: 'Fineliner',
  tip: 'ink-point',
  size: 9,
  hardness: 100,
  spacing: 5,
  scatter: 0,
  angle: 0,
  opacity: 100,
  sizeJitter: 6,
  pen: { lightestSize: 95 },
  // The tip is a height, and the texture even but where a stroke starts: a dot.
  texture: { picture: 'ink-rest', blendMode: 'height', fill: 78, scale: 180 },
};

export default fineliner;
