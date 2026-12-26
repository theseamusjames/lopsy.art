import type { MediaBrush } from '../media-brushes';

const compressedCharcoal: MediaBrush = {
  family: 'charcoal',
  order: 2,
  name: 'Compressed Charcoal',
  tip: 'charcoal-block',
  size: 27,
  hardness: 100,
  spacing: 4,
  scatter: 0,
  angle: 14,
  opacity: 97,
  sizeJitter: 12,
  angleJitter: 3,
  opacityJitter: 6,
  speedSize: 12,
  speedSensitivity: 'low',
  pen: { lightestSize: 70, lightestOpacity: 12, flatSize: 240 },
  texture: { picture: 'charcoal-tooth', blendMode: 'overlay', scale: 90, isPaper: true },
};

export default compressedCharcoal;
