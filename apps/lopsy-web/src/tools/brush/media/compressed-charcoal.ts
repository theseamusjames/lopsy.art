import type { MediaBrush } from '../media-brushes';

const compressedCharcoal: MediaBrush = {
  family: 'charcoal',
  order: 2,
  name: 'Compressed Charcoal',
  tip: 'charcoal-block',
  size: 25,
  hardness: 100,
  spacing: 4,
  scatter: 0,
  angle: 14,
  opacity: 76,
  sizeJitter: 12,
  angleJitter: 3,
  opacityJitter: 12,
  speedSize: 25,
  speedSensitivity: 'low',
  texture: { picture: 'charcoal-tooth', blendMode: 'overlay', scale: 90, isPaper: true },
};

export default compressedCharcoal;
