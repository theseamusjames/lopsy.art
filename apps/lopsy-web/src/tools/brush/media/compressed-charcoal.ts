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
    lightestSize: 75, lightestOpacity: 14, flatSize: 240,
    mousePressure: 22, mouseSpeed: 60, mouseTaper: 75,
  },
  texture: { picture: 'charcoal-tooth', blendMode: 'overlay', scale: 100, isPaper: true },
};

export default compressedCharcoal;
