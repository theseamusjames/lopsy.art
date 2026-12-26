import type { MediaBrush } from '../media-brushes';

const chalkStick: MediaBrush = {
  family: 'chalk',
  order: 1,
  name: 'Chalk Stick',
  tip: 'chalk-stub',
  size: 23,
  hardness: 100,
  spacing: 12,
  scatter: 3,
  angle: 0,
  opacity: 74,
  sizeJitter: 18,
  angleJitter: 100,
  opacityJitter: 22,
  speedSize: 20,
  speedSensitivity: 'low',
  texture: { picture: 'chalk-crumble', blendMode: 'overlay', scale: 90, isPaper: true },
};

export default chalkStick;
