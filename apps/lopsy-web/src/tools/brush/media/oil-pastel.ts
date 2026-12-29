import type { MediaBrush } from '../media-brushes';

const oilPastel: MediaBrush = {
  family: 'pastel',
  order: 3,
  name: 'Oil Pastel',
  tip: 'pastel-oil-stub',
  size: 34,
  hardness: 100,
  spacing: 3,
  scatter: 0,
  angle: 0,
  isTurnedByStroke: true,
  isSmooth: true,
  opacity: 100,
  body: 46,
  push: 60,
  tipVariation: 60,
  sizeJitter: 5,
  speedSize: 8,
  speedSensitivity: 'low',
  pen: {
    lightestSize: 78, lightestOpacity: 24, flatSize: 220,
    mousePressure: 50, mouseSpeed: 80, mouseTaper: 45,
  },
  texture: {
    picture: 'pastel-oil-clots', blendMode: 'height', scale: 100, isPaper: true,
    fill: 92, softness: 34, buildUp: 60, isRanked: false,
  },
};

export default oilPastel;
