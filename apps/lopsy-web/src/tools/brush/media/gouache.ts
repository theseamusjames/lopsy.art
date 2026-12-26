import type { MediaBrush } from '../media-brushes';

const gouache: MediaBrush = {
  family: 'gouache',
  order: 1,
  name: 'Gouache',
  tip: 'gouache-round',
  size: 52,
  hardness: 100,
  spacing: 3,
  scatter: 0,
  angle: 0,
  opacity: 100,
  sizeJitter: 14,
  angleJitter: 3,
  isTurnedByStroke: true,
  pen: { lightestSize: 30, lightestOpacity: 92 },
  texture: { picture: 'paint-load', blendMode: 'overlay', scale: 300 },
};

export default gouache;
