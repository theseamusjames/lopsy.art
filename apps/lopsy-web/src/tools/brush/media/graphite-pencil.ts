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
  opacity: 70,
  sizeJitter: 18,
  speedSize: 60,
  speedSensitivity: 'med',
  pen: { lightestSize: 50, lightestOpacity: 6, flatSize: 500 },
  texture: { picture: 'paper-tooth', blendMode: 'overlay', scale: 75, isPaper: true },
};

export default graphitePencil;
