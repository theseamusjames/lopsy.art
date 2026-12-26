import type { MediaBrush } from '../media-brushes';

const softPastel: MediaBrush = {
  family: 'pastel',
  order: 1,
  name: 'Soft Pastel',
  tip: 'pastel-stub',
  size: 41,
  hardness: 100,
  spacing: 4,
  scatter: 1,
  angle: 0,
  isTurnedByStroke: true,
  isSmooth: true,
  opacity: 96,
  sizeJitter: 14,
  angleJitter: 5,
  speedSize: 8,
  speedSensitivity: 'low',
  pen: {
    lightestSize: 80, lightestOpacity: 28, flatSize: 200,
    mousePressure: 40, mouseSpeed: 60, mouseTaper: 65,
  },
  texture: {
    picture: 'pastel-velvet', blendMode: 'height', scale: 100, isPaper: true,
    fill: 92, softness: 70, haze: 5, buildUp: 70,
  },
};

export default softPastel;
