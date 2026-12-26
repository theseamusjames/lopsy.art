import type { MediaBrush } from '../media-brushes';

const softPencil: MediaBrush = {
  family: 'pencil',
  order: 2,
  name: 'Soft Pencil',
  tip: 'pencil-blunt',
  size: 15,
  hardness: 100,
  spacing: 7,
  scatter: 3,
  angle: 0,
  isTurnedByStroke: true,
  isSmooth: true,
  opacity: 86,
  sizeJitter: 16,
  angleJitter: 12,
  speedSize: 10,
  speedSensitivity: 'low',
  pen: {
    lightestSize: 45, lightestOpacity: 7, flatSize: 300,
    mousePressure: 36, mouseSpeed: 60, mouseTaper: 55,
  },
  texture: { picture: 'pencil-soft-tooth', blendMode: 'overlay', scale: 90, isPaper: true },
};

export default softPencil;
