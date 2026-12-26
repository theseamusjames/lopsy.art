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
  tipVariation: 100,
  dryOut: 55,
  pen: {
    lightestSize: 82, lightestOpacity: 80,
    mousePressure: 75, mouseSpeed: 20, mouseTaper: 25,
  },
  texture: { picture: 'paint-thickness', blendMode: 'overlay', scale: 300 },
};

export default acrylicFlat;
