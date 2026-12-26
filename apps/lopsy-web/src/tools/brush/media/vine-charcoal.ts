import type { MediaBrush } from '../media-brushes';

const vineCharcoal: MediaBrush = {
  family: 'charcoal',
  order: 1,
  name: 'Vine Charcoal',
  tip: 'charcoal-vine',
  size: 36,
  hardness: 100,
  spacing: 5,
  scatter: 2,
  angle: 0,
  isTurnedByStroke: true,
  opacity: 80,
  sizeJitter: 22,
  angleJitter: 8,
  opacityJitter: 35,
  speedSize: 8,
  speedSensitivity: 'low',
  pen: { lightestSize: 60, lightestOpacity: 16, flatSize: 320 },
  texture: {
    picture: 'charcoal-dust', scale: 100, isPaper: true,
    blendMode: 'height', fill: 90, softness: 48, haze: 28, buildUp: 45,
  },
};

export default vineCharcoal;
