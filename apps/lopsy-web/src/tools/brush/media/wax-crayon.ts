import type { MediaBrush } from '../media-brushes';

const waxCrayon: MediaBrush = {
  family: 'pastel',
  order: 2,
  name: 'Wax Crayon',
  tip: 'crayon-point',
  size: 20,
  hardness: 100,
  spacing: 4,
  scatter: 1,
  angle: 0,
  isTurnedByStroke: true,
  isSmooth: true,
  opacity: 86,
  sizeJitter: 24,
  angleJitter: 3,
  speedSize: 8,
  speedSensitivity: 'low',
  pen: { lightestSize: 75, lightestOpacity: 22, flatSize: 250 },
  texture: { picture: 'crayon-skips', blendMode: 'overlay', scale: 80, isPaper: true },
};

export default waxCrayon;
