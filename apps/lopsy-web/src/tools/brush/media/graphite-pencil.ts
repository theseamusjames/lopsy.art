import type { MediaBrush } from '../media-brushes';

const graphitePencil: MediaBrush = {
  family: 'pencil',
  order: 1,
  name: 'Graphite Pencil',
  tip: 'pencil-lead',
  size: 6,
  hardness: 100,
  spacing: 8,
  scatter: 1,
  angle: 0,
  isSmooth: true,
  opacity: 80,
  sizeJitter: 10,
  angleJitter: 100,
  speedSize: 20,
  speedSensitivity: 'low',
  pen: {
    lightestSize: 50, lightestOpacity: 6, flatSize: 400, curve: 85,
    mousePressure: 48, mouseSpeed: 60, mouseTaper: 60,
  },
  texture: { picture: 'pencil-graphite-tooth', blendMode: 'overlay', scale: 80, isPaper: true },
};

export default graphitePencil;
