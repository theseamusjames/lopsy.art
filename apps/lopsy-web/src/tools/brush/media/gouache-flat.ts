import type { MediaBrush } from '../media-brushes';

const gouacheFlat: MediaBrush = {
  family: 'gouache',
  order: 2,
  name: 'Gouache Flat',
  tip: 'gouache-square',
  size: 56,
  hardness: 100,
  spacing: 1,
  scatter: 0,
  angle: 0,
  opacity: 100,
  isSmooth: true,
  isTurnedByStroke: true,
  tipVariation: 50,
  edgeVariation: 90,
  streakiness: 5,
  dryOut: 36,
  dryLook: 18,
  pen: {
    lightestSize: 55, lightestOpacity: 30,
    mousePressure: 85, mouseSpeed: 15,
  },
  texture: { picture: 'gouache-dry-tooth', blendMode: 'height', fill: 100, softness: 34, isRanked: false, scale: 100, isPaper: true },
};

export default gouacheFlat;
