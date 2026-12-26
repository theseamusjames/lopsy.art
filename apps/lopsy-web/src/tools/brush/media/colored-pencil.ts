import type { MediaBrush } from '../media-brushes';

const coloredPencil: MediaBrush = {
  family: 'pencil',
  order: 3,
  name: 'Colored Pencil',
  tip: 'pencil-lead',
  size: 9,
  hardness: 100,
  spacing: 8,
  scatter: 3,
  angle: 0,
  isSmooth: true,
  opacity: 78,
  sizeJitter: 15,
  angleJitter: 100,
  speedSize: 10,
  speedSensitivity: 'low',
  pen: {
    lightestSize: 60, lightestOpacity: 10, flatSize: 300,
    mousePressure: 45, mouseSpeed: 60, mouseTaper: 55,
  },
  texture: { picture: 'pencil-wax-tooth', blendMode: 'overlay', scale: 100, isPaper: true },
};

export default coloredPencil;
