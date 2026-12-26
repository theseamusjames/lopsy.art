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
  dryLook: 100,
  pooling: 30,
  wetEdge: 7,
  pen: {
    lightestSize: 35, lightestOpacity: 90, curve: 70, isPointed: true,
    mousePressure: 75, mouseSpeed: 75, mouseTaper: 65, mouseTaperLength: 130,
  },
  texture: { picture: 'paper-cold-press', blendMode: 'overlay', scale: 100, isPaper: true },
};

export default gouache;
