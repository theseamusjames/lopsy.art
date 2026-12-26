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
  opacity: 70,
  sizeJitter: 18,
  angleJitter: 100,
  speedSize: 25,
  speedSensitivity: 'med',
  pen: { lightestSize: 50, lightestOpacity: 6, flatSize: 400 },
  texture: { picture: 'paper-tooth', blendMode: 'overlay', scale: 75, isPaper: true },
};

export default graphitePencil;
