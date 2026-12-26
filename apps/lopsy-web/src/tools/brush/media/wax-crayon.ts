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
  opacity: 94,
  streakiness: 25,
  sizeJitter: 14,
  angleJitter: 3,
  speedSize: 8,
  speedSensitivity: 'low',
  pen: {
    lightestSize: 75, lightestOpacity: 50, flatSize: 320,
    mousePressure: 34, mouseSpeed: 60, mouseTaper: 65,
  },
  texture: {
    picture: 'crayon-skips', blendMode: 'height', scale: 90, isPaper: true,
    fill: 80, softness: 46, haze: 14, buildUp: 45, isRanked: false,
  },
};

export default waxCrayon;
