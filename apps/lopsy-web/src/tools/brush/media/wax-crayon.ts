import type { MediaBrush } from '../media-brushes';

const waxCrayon: MediaBrush = {
  family: 'pastel',
  order: 2,
  name: 'Wax Crayon',
  tip: 'crayon-point',
  size: 21,
  hardness: 100,
  spacing: 11,
  scatter: 3,
  angle: 0,
  isTurnedByStroke: true,
  isSmooth: true,
  opacity: 76,
  sizeJitter: 14,
  angleJitter: 3,
  speedSize: 8,
  speedSensitivity: 'low',
  pen: {
    lightestSize: 75, lightestOpacity: 24, flatSize: 320,
    mousePressure: 36, mouseSpeed: 60, mouseTaper: 65,
  },
  texture: { picture: 'crayon-skips', blendMode: 'overlay', scale: 90, isPaper: true },
};

export default waxCrayon;
