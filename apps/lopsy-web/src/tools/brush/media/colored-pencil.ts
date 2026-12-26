import type { MediaBrush } from '../media-brushes';

const coloredPencil: MediaBrush = {
  family: 'pencil',
  order: 3,
  name: 'Colored Pencil',
  tip: null,
  size: 7,
  hardness: 60,
  spacing: 10,
  scatter: 3,
  angle: 0,
  opacity: 40,
  sizeJitter: 18,
  opacityJitter: 15,
  speedSize: 45,
  speedSensitivity: 'med',
  texture: { picture: 'pencil-wax-tooth', blendMode: 'overlay', scale: 80, isPaper: true },
};

export default coloredPencil;
