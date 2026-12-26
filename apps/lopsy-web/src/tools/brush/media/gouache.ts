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
  isSmooth: true,
  isTurnedByStroke: true,
  dryOut: 24,
  tipVariation: 100,
  pen: { lightestSize: 28, lightestOpacity: 85 },
  texture: { picture: 'paper-cold-press', blendMode: 'overlay', scale: 100, isPaper: true },
};

export default gouache;
