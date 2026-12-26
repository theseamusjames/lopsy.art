import type { MediaBrush } from '../media-brushes';

const softPastel: MediaBrush = {
  family: 'pastel',
  order: 1,
  name: 'Soft Pastel',
  tip: 'pastel-stub',
  size: 37,
  hardness: 100,
  spacing: 6,
  scatter: 2,
  angle: 0,
  opacity: 72,
  sizeJitter: 18,
  angleJitter: 40,
  opacityJitter: 14,
  speedSize: 20,
  speedSensitivity: 'low',
  texture: { picture: 'pastel-velvet', blendMode: 'overlay', scale: 90, isPaper: true },
};

export default softPastel;
