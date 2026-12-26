import type { MediaBrush } from '../media-brushes';

const oilBristle: MediaBrush = {
  family: 'oil',
  order: 1,
  name: 'Oil Bristle',
  tip: 'oil-bristle',
  size: 66,
  hardness: 100,
  spacing: 3,
  scatter: 0,
  angle: 0,
  opacity: 100,
  isSmooth: true,
  isTurnedByStroke: true,
  dryOut: 16,
  tipVariation: 100,
  pen: { lightestSize: 65, lightestOpacity: 80 },
  texture: { picture: 'canvas-weave', blendMode: 'overlay', scale: 120, isPaper: true },
};

export default oilBristle;
