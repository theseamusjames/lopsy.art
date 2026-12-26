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
  fineLines: true,
  opacity: 90,
  sizeJitter: 16,
  angleJitter: 12,
  speedSize: 10,
  speedSensitivity: 'low',
  pen: {
    lightestSize: 26, lightestOpacity: 7, flatSize: 300,
    mousePressure: 38, mouseSpeed: 60, mouseTaper: 55,
  },
  texture: {
    picture: 'pencil-soft-tooth', blendMode: 'overlay', scale: 90, isPaper: true,
    buildUp: 45,
  },
};

export default softPencil;
