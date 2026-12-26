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
  edgeVariation: 25,
  streakiness: 10,
  dryOut: 55,
  dryLook: 75,
  pooling: 30,
  wetEdge: 7,
  pen: {
    lightestSize: 45, lightestOpacity: 90, curve: 70,
    mousePressure: 75, mouseSpeed: 75, mouseTaper: 50, mouseTaperLength: 100,
  },
  texture: { picture: 'paint-thickness', blendMode: 'overlay', scale: 300, startsAnywhere: true },
};

export default gouache;
