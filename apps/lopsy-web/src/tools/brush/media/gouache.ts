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
  tipVariation: 100,
  dryOut: 55,
  pooling: 30,
  pen: {
    lightestSize: 45, lightestOpacity: 90,
    mousePressure: 62, mouseSpeed: 40, mouseTaper: 55,
  },
  texture: { picture: 'paint-thickness', blendMode: 'overlay', scale: 300 },
};

export default gouache;
