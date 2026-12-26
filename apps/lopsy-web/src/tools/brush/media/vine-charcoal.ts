import type { MediaBrush } from '../media-brushes';

const vineCharcoal: MediaBrush = {
  family: 'charcoal',
  order: 1,
  name: 'Vine Charcoal',
  tip: 'charcoal-vine',
  size: 34,
  hardness: 100,
  spacing: 8,
  scatter: 3,
  angle: 0,
  opacity: 50,
  sizeJitter: 28,
  angleJitter: 35,
  opacityJitter: 30,
  speedSize: 25,
  speedSensitivity: 'low',
  texture: { picture: 'charcoal-dust', blendMode: 'overlay', scale: 100, isPaper: true },
};

export default vineCharcoal;
