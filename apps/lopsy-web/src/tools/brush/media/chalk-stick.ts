import type { MediaBrush } from '../media-brushes';

const chalkStick: MediaBrush = {
  family: 'chalk',
  order: 1,
  name: 'Chalk Stick',
  tip: 'chalk-stub',
  size: 24,
  hardness: 100,
  spacing: 12,
  scatter: 3,
  angle: 0,
  opacity: 96,
  sizeJitter: 18,
  angleJitter: 100,
  opacityJitter: 22,
  speedSize: 10,
  speedSensitivity: 'low',
  pen: { lightestSize: 75, lightestOpacity: 40, flatSize: 240 },
  texture: { picture: 'chalk-crumble', blendMode: 'height', fill: 90, scale: 80, isPaper: true },
};

export default chalkStick;
