import type { MediaBrush } from '../media-brushes';

const graphitePencil: MediaBrush = {
  family: 'pencil',
  order: 1,
  name: 'Graphite Pencil',
  tip: null,
  size: 5,
  hardness: 55,
  spacing: 10,
  scatter: 3,
  angle: 0,
  opacity: 42,
  sizeJitter: 24,
  speedSize: 60,
  speedSensitivity: 'med',
  texture: { picture: 'paper-tooth', blendMode: 'overlay', scale: 100 },
};

export default graphitePencil;
