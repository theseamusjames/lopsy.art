import type { MediaBrush } from '../media-brushes';

const acrylicFlat: MediaBrush = {
  family: 'acrylic',
  order: 1,
  name: 'Acrylic Flat',
  tip: 'acrylic-flat',
  size: 64,
  hardness: 100,
  spacing: 3,
  scatter: 0,
  angle: 0,
  opacity: 100,
  isSmooth: true,
  isTurnedByStroke: true,
  dryOut: 20,
  tipVariation: 100,
  pen: { lightestSize: 82, lightestOpacity: 75 },
  texture: { picture: 'paper-cold-press', blendMode: 'overlay', scale: 60, isPaper: true },
};

export default acrylicFlat;
