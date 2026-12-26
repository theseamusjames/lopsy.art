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
  sizeJitter: 16,
  isSmooth: true,
  isTurnedByStroke: true,
  tipVariation: 100,
  dryOut: 55,
  pooling: 30,
  wetEdge: 7,
  pen: {
    lightestSize: 8, lightestOpacity: 90, curve: 50,
    mousePressure: 66, mouseSpeed: 75, mouseTaper: 45,
  },
  texture: { picture: 'paint-thickness', blendMode: 'overlay', scale: 300 },
};

export default gouache;
