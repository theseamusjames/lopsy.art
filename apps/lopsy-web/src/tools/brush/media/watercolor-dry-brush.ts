import type { MediaBrush } from '../media-brushes';

const watercolorDryBrush: MediaBrush = {
  family: 'watercolor',
  order: 2,
  name: 'Watercolor Dry Brush',
  tip: 'dry-round',
  size: 64,
  hardness: 100,
  spacing: 1.5,
  scatter: 0,
  angle: 0,
  opacity: 66,
  isSmooth: true,
  isTurnedByStroke: true,
  tipVariation: 100,
  dryOut: 19,
  dryLook: 40,
  pen: {
    lightestSize: 40, lightestOpacity: 45,
    mousePressure: 66, mouseSpeed: 40, mouseTaper: 40,
  },
  texture: { picture: 'paper-rough', blendMode: 'height', fill: 86, softness: 34, buildUp: 30, scale: 120, isPaper: true },
};

export default watercolorDryBrush;
