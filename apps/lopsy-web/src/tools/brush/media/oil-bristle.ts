import type { MediaBrush } from '../media-brushes';

const oilBristle: MediaBrush = {
  family: 'oil',
  order: 1,
  name: 'Oil Bristle',
  tip: 'oil-bristle',
  size: 66,
  hardness: 100,
  spacing: 1.5,
  scatter: 0,
  angle: 0,
  opacity: 100,
  isSmooth: true,
  isTurnedByStroke: true,
  fineLines: true,
  body: 60,
  push: 20,
  tipVariation: 60,
  edgeVariation: 50,
  streakiness: 16,
  dryOut: 42,
  dryLook: 80,
  pen: {
    lightestSize: 65, lightestOpacity: 85,
    mousePressure: 70, mouseSpeed: 30, mouseTaper: 35,
  },
  texture: { picture: 'paint-thickness', blendMode: 'overlay', scale: 300, startsAnywhere: true },
};

export default oilBristle;
