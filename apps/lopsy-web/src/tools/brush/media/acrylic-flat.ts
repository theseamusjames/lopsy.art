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
  isTurnedByStroke: true,
  pen: { lightestSize: 82, lightestOpacity: 75 },
  texture: { picture: 'paper-cold-press', blendMode: 'overlay', scale: 100, isPaper: true },
};

export default acrylicFlat;
