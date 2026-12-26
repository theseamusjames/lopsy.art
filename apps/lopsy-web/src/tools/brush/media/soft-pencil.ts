import type { MediaBrush } from '../media-brushes';

const softPencil: MediaBrush = {
  family: 'pencil',
  order: 2,
  name: 'Soft Pencil',
  tip: 'pencil-blunt',
  size: 15,
  hardness: 100,
  spacing: 7,
  scatter: 2,
  angle: 0,
  opacity: 88,
  sizeJitter: 16,
  angleJitter: 100,
  speedSize: 10,
  speedSensitivity: 'low',
  pen: { lightestSize: 45, lightestOpacity: 12, flatSize: 300 },
  texture: { picture: 'pencil-soft-tooth', blendMode: 'overlay', scale: 85, isPaper: true },
};

export default softPencil;
