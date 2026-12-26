import type { MediaBrush } from '../media-brushes';

const chalkStick: MediaBrush = {
  family: 'chalk',
  order: 1,
  name: 'Chalk Stick',
  tip: 'chalk-stub',
  size: 26,
  hardness: 100,
  spacing: 4,
  scatter: 1,
  angle: 0,
  isTurnedByStroke: true,
  opacity: 95,
  sizeJitter: 14,
  angleJitter: 6,
  opacityJitter: 15,
  speedSize: 8,
  speedSensitivity: 'low',
  pen: { lightestSize: 75, lightestOpacity: 26, flatSize: 240 },
  texture: {
    picture: 'chalk-crumble', scale: 100, isPaper: true,
    blendMode: 'height', fill: 90, softness: 42, haze: 14, buildUp: 50,
  },
};

export default chalkStick;
