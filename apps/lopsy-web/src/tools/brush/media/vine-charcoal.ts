import type { MediaBrush } from '../media-brushes';

const vineCharcoal: MediaBrush = {
  family: 'charcoal',
  order: 1,
  name: 'Vine Charcoal',
  tip: 'charcoal-vine',
  size: 36,
  hardness: 100,
  spacing: 6,
  scatter: 2,
  angle: 0,
  isTurnedByStroke: true,
  isSmooth: true,
  opacity: 56,
  sizeJitter: 18,
  angleJitter: 8,
  speedSize: 8,
  speedSensitivity: 'low',
  pen: {
    lightestSize: 60, lightestOpacity: 20, flatSize: 320,
    mousePressure: 58, mouseSpeed: 60, mouseTaper: 60,
  },
  texture: { picture: 'charcoal-dust', blendMode: 'overlay', scale: 100, isPaper: true },
};

export default vineCharcoal;
