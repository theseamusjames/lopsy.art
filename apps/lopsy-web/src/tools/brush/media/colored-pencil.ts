import type { MediaBrush } from '../media-brushes';

const coloredPencil: MediaBrush = {
  family: 'pencil',
  order: 3,
  name: 'Colored Pencil',
  tip: null,
  size: 8,
  hardness: 60,
  spacing: 10,
  scatter: 3,
  angle: 0,
  opacity: 74,
  sizeJitter: 18,
  opacityJitter: 15,
  speedSize: 20,
  speedSensitivity: 'med',
  pen: { lightestSize: 60, lightestOpacity: 26, flatSize: 300 },
  texture: { picture: 'pencil-wax-tooth', blendMode: 'height', fill: 76, scale: 75, isPaper: true },
};

export default coloredPencil;
