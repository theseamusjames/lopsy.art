import type { MediaBrush } from '../media-brushes';

const acrylicFlat: MediaBrush = {
  family: 'acrylic',
  order: 1,
  name: 'Acrylic Flat',
  tip: 'acrylic-flat',
  size: 64,
  hardness: 100,
  spacing: 1.5,
  scatter: 0,
  angle: 0,
  opacity: 100,
  isSmooth: true,
  isTurnedByStroke: true,
  body: 30,
  push: 15,
  tipVariation: 100,
  edgeVariation: 100,
  streakiness: 12,
  dryOut: 55,
  dryLook: 70,
  pen: {
    lightestSize: 82, lightestOpacity: 95,
    mousePressure: 75, mouseSpeed: 20, mouseTaper: 25,
  },
  texture: { picture: 'paint-thickness', blendMode: 'overlay', scale: 300, startsAnywhere: true },
};

export default acrylicFlat;
