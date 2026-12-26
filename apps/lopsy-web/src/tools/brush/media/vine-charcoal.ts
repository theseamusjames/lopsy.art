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
  opacity: 84,
  streakiness: 20,
  sizeJitter: 18,
  angleJitter: 8,
  speedSize: 8,
  speedSensitivity: 'low',
  pen: {
    lightestSize: 60, lightestOpacity: 46, flatSize: 320,
    mousePressure: 36, mouseSpeed: 60, mouseTaper: 60,
  },
  texture: {
    picture: 'charcoal-dust', blendMode: 'height', scale: 110, isPaper: true,
    fill: 80, softness: 88, haze: 12, buildUp: 45, isRanked: false,
  },
};

export default vineCharcoal;
