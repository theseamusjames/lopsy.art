import type { MediaBrush } from '../media-brushes';

const waxCrayon: MediaBrush = {
  family: 'pastel',
  order: 2,
  name: 'Wax Crayon',
  tip: 'crayon-point',
  size: 18,
  hardness: 100,
  spacing: 4,
  scatter: 0,
  angle: 0,
  opacity: 60,
  sizeJitter: 16,
  opacityJitter: 14,
  speedSize: 15,
  speedSensitivity: 'low',
  texture: { picture: 'crayon-skips', blendMode: 'overlay', scale: 80, isPaper: true },
};

export default waxCrayon;
