import type { MediaBrush } from '../media-brushes';

const softPastel: MediaBrush = {
  family: 'pastel',
  order: 1,
  name: 'Soft Pastel',
  tip: 'pastel-stub',
  size: 40,
  hardness: 100,
  spacing: 6,
  scatter: 2,
  angle: 0,
  opacity: 94,
  sizeJitter: 18,
  angleJitter: 40,
  opacityJitter: 14,
  speedSize: 10,
  speedSensitivity: 'low',
  pen: { lightestSize: 75, lightestOpacity: 14, flatSize: 200 },
  texture: { picture: 'pastel-velvet', blendMode: 'overlay', scale: 90, isPaper: true },
};

export default softPastel;
