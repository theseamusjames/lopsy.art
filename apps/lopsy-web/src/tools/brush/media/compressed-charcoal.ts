import type { MediaBrush } from '../media-brushes';

const compressedCharcoal: MediaBrush = {
  family: 'charcoal',
  order: 2,
  name: 'Compressed Charcoal',
  tip: 'charcoal-block',
  size: 27,
  hardness: 100,
  spacing: 4,
  scatter: 0,
  angle: 0,
  isTurnedByStroke: true,
  opacity: 98,
  sizeJitter: 10,
  angleJitter: 3,
  speedSize: 8,
  speedSensitivity: 'low',
  pen: { lightestSize: 75, lightestOpacity: 28, flatSize: 240 },
  texture: {
    picture: 'charcoal-tooth', scale: 90, isPaper: true,
    blendMode: 'height', fill: 89, softness: 20, haze: 6, buildUp: 55,
  },
};

export default compressedCharcoal;
