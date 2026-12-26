import type { MediaBrush } from '../media-brushes';

const softPastel: MediaBrush = {
  family: 'pastel',
  order: 1,
  name: 'Soft Pastel',
  tip: 'pastel-stub',
  size: 40,
  hardness: 100,
  spacing: 3,
  scatter: 1,
  angle: 0,
  isTurnedByStroke: true,
  opacity: 97,
  sizeJitter: 12,
  angleJitter: 5,
  opacityJitter: 10,
  speedSize: 8,
  speedSensitivity: 'low',
  pen: { lightestSize: 80, lightestOpacity: 26, flatSize: 200 },
  texture: {
    picture: 'pastel-velvet', scale: 100, isPaper: true,
    blendMode: 'height', fill: 93, softness: 38, haze: 17, buildUp: 70,
  },
};

export default softPastel;
