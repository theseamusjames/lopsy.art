import type { MediaBrush } from '../media-brushes';

const compressedCharcoal: MediaBrush = {
  family: 'charcoal',
  order: 2,
  name: 'Compressed Charcoal',
  tip: 'charcoal-block',
  size: 29,
  hardness: 100,
  spacing: 7,
  scatter: 2,
  angle: 0,
  isTurnedByStroke: true,
  isSmooth: true,
  opacity: 96,
  sizeJitter: 14,
  angleJitter: 5,
  speedSize: 8,
  speedSensitivity: 'low',
  pen: {
    lightestSize: 75, lightestOpacity: 42, flatSize: 240,
    mousePressure: 24, mouseSpeed: 60, mouseTaper: 75,
  },
  texture: {
    picture: 'charcoal-tooth', blendMode: 'height', scale: 100, isPaper: true,
    fill: 82, softness: 62, buildUp: 30, isRanked: false,
  },
};

export default compressedCharcoal;
