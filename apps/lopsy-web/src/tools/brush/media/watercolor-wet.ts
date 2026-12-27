import type { MediaBrush } from '../media-brushes';

const watercolorWet: MediaBrush = {
  family: 'watercolor',
  order: 4,
  name: 'Watercolor Wet',
  tip: 'watercolor-drop',
  size: 118,
  hardness: 100,
  spacing: 3,
  scatter: 1,
  angle: 0,
  opacity: 54,
  sizeJitter: 38,
  angleJitter: 100,
  isSmooth: true,
  isWash: true,
  fade: 5000,
  pooling: 20,
  pen: {
    lightestSize: 45, lightestOpacity: 55, flatSize: 150,
    mousePressure: 66, mouseSpeed: 50, mouseTaper: 45, mouseTaperLength: 80,
  },
  // The tip is a slope and the texture how far water runs: together they are the feathered edge.
  texture: { picture: 'watercolor-bloom', blendMode: 'height', fill: 76, softness: 70, haze: 32, isRanked: false, scale: 170, isPaper: true },
};

export default watercolorWet;
