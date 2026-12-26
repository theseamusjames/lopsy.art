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
  opacity: 84,
  sizeJitter: 24,
  angleJitter: 3,
  opacityJitter: 10,
  speedSize: 8,
  speedSensitivity: 'low',
  pen: { lightestSize: 75, lightestOpacity: 22, flatSize: 160 },
  texture: { picture: 'crayon-skips', blendMode: 'overlay', scale: 80, isPaper: true },
};

export default waxCrayon;
