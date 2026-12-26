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
  opacity: 92,
  sizeJitter: 15,
  angleJitter: 100,
  speedSize: 10,
  speedSensitivity: 'low',
  pen: { lightestSize: 60, lightestOpacity: 10, flatSize: 300 },
  texture: {
    picture: 'pencil-wax-tooth', scale: 100, isPaper: true,
    blendMode: 'height', fill: 80, softness: 58, haze: 22, buildUp: 50,
  },
};

export default coloredPencil;
