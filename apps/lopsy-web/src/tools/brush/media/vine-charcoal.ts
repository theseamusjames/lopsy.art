import type { MediaBrush } from '../media-brushes';

const vineCharcoal: MediaBrush = {
  family: 'charcoal',
  order: 1,
  name: 'Vine Charcoal',
  tip: 'charcoal-vine',
  size: 38,
  hardness: 100,
  spacing: 8,
  scatter: 3,
  angle: 0,
  opacity: 76,
  sizeJitter: 28,
  angleJitter: 35,
  opacityJitter: 30,
  speedSize: 12,
  speedSensitivity: 'low',
  pen: { lightestSize: 60, lightestOpacity: 32, flatSize: 320 },
  texture: { picture: 'charcoal-dust', blendMode: 'height', fill: 86, scale: 80, isPaper: true },
};

export default vineCharcoal;
