import type { MediaBrush } from '../media-brushes';

const graphitePencil: MediaBrush = {
  family: 'pencil',
  order: 1,
  name: 'Graphite Pencil',
  tip: 'pencil-lead',
  size: 7,
  hardness: 100,
  spacing: 8,
  scatter: 1,
  angle: 0,
  isSmooth: true,
  fineLines: true,
  opacity: 82,
  sizeJitter: 10,
  angleJitter: 100,
  speedSize: 20,
  speedSensitivity: 'low',
  pen: {
    lightestSize: 22, lightestOpacity: 6, flatSize: 400, curve: 85,
    mousePressure: 46, mouseSpeed: 60, mouseTaper: 60,
  },
  texture: {
    picture: 'pencil-graphite-tooth', blendMode: 'overlay', scale: 80, isPaper: true,
    buildUp: 45,
  },
};

export default graphitePencil;
