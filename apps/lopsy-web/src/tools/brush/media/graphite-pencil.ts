import type { MediaBrush } from '../media-brushes';

const graphitePencil: MediaBrush = {
  family: 'pencil',
  order: 1,
  name: 'Graphite Pencil',
  tip: 'pencil-lead',
  size: 6,
  hardness: 100,
  spacing: 10,
  scatter: 3,
  angle: 0,
  isSmooth: true,
  opacity: 68,
  sizeJitter: 18,
  angleJitter: 100,
  speedSize: 20,
  speedSensitivity: 'low',
  pen: { lightestSize: 50, lightestOpacity: 7, flatSize: 400 },
  texture: { picture: 'pencil-graphite-tooth', blendMode: 'overlay', scale: 85, isPaper: true },
};

export default graphitePencil;
