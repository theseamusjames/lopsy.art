import type { MediaBrush } from '../media-brushes';

const chalkStick: MediaBrush = {
  family: 'chalk',
  order: 1,
  name: 'Chalk Stick',
  tip: 'chalk-stub',
  size: 26,
  hardness: 100,
  spacing: 5,
  scatter: 2,
  angle: 0,
  isTurnedByStroke: true,
  isSmooth: true,
  opacity: 96,
  sizeJitter: 16,
  angleJitter: 6,
  speedSize: 8,
  speedSensitivity: 'low',
  pen: {
    lightestSize: 75, lightestOpacity: 42, flatSize: 240,
    mousePressure: 30, mouseSpeed: 60, mouseTaper: 65,
  },
  texture: {
    picture: 'chalk-crumble', blendMode: 'height', scale: 100, isPaper: true,
    fill: 90, softness: 40, buildUp: 35,
  },
};

export default chalkStick;
