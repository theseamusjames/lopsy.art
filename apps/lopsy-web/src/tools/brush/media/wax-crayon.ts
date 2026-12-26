import type { MediaBrush } from '../media-brushes';

const waxCrayon: MediaBrush = {
  family: 'pastel',
  order: 2,
  name: 'Wax Crayon',
  tip: 'crayon-point',
  size: 20,
  hardness: 100,
  spacing: 4,
  scatter: 0,
  angle: 0,
  opacity: 84,
  sizeJitter: 16,
  opacityJitter: 14,
  speedSize: 8,
  speedSensitivity: 'low',
  pen: { lightestSize: 75, lightestOpacity: 20, flatSize: 160 },
  texture: { picture: 'crayon-skips', blendMode: 'overlay', scale: 80, isPaper: true },
};

export default waxCrayon;
