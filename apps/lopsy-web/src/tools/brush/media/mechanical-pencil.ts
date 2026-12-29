import type { MediaBrush } from '../media-brushes';

const mechanicalPencil: MediaBrush = {
  family: 'pencil',
  order: 4,
  name: 'Mechanical Pencil',
  tip: null,
  size: 2,
  hardness: 100,
  spacing: 12,
  scatter: 0,
  angle: 0,
  isSmooth: true,
  fineLines: true,
  opacity: 54,
  pen: {
    lightestSize: 92, lightestOpacity: 10, curve: 60,
    mousePressure: 28, mouseSpeed: 60,
  },
  texture: {
    picture: 'pencil-lead-sparkle', blendMode: 'overlay', scale: 100, isPaper: true,
    buildUp: 30,
  },
};

export default mechanicalPencil;
