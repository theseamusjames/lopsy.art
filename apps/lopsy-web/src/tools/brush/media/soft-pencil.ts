import type { MediaBrush } from '../media-brushes';

const softPencil: MediaBrush = {
  family: 'pencil',
  order: 2,
  name: 'Soft Pencil',
  tip: 'pencil-blunt',
  size: 12,
  hardness: 100,
  spacing: 8,
  scatter: 2,
  angle: 0,
  opacity: 64,
  sizeJitter: 20,
  angleJitter: 10,
  opacityJitter: 12,
  speedSize: 45,
  speedSensitivity: 'med',
  texture: { picture: 'pencil-soft-tooth', blendMode: 'overlay', scale: 90, isPaper: true },
};

export default softPencil;
