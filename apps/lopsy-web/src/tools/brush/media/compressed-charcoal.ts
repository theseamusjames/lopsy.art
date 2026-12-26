import type { MediaBrush } from '../media-brushes';

const compressedCharcoal: MediaBrush = {
  family: 'charcoal',
  order: 2,
  name: 'Compressed Charcoal',
  tip: 'charcoal-block',
  size: 29,
  hardness: 100,
  spacing: 7,
  scatter: 2,
  angle: 0,
  isTurnedByStroke: true,
  isSmooth: true,
  opacity: 98,
  sizeJitter: 14,
  angleJitter: 5,
  speedSize: 8,
  speedSensitivity: 'low',
  pen: { lightestSize: 75, lightestOpacity: 17, flatSize: 240 },
  texture: { picture: 'charcoal-tooth', blendMode: 'overlay', scale: 75, isPaper: true },
};

export default compressedCharcoal;
