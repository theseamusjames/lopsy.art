import type { MediaBrush } from '../media-brushes';

const softPencil: MediaBrush = {
  family: 'pencil',
  order: 2,
  name: 'Soft Pencil',
  tip: 'pencil-blunt',
  size: 15,
  hardness: 100,
  spacing: 8,
  scatter: 2,
  angle: 0,
  opacity: 93,
  sizeJitter: 20,
  angleJitter: 10,
  speedSize: 20,
  speedSensitivity: 'med',
  pen: { lightestSize: 45, lightestOpacity: 28, flatSize: 300 },
  texture: { picture: 'pencil-soft-tooth', blendMode: 'height', fill: 84, scale: 80, isPaper: true },
};

export default softPencil;
