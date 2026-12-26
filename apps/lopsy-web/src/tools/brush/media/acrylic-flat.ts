import type { MediaBrush } from '../media-brushes';

const acrylicFlat: MediaBrush = {
  family: 'acrylic',
  order: 1,
  name: 'Acrylic Flat',
  tip: 'acrylic-flat',
  size: 64,
  hardness: 100,
  spacing: 3,
  scatter: 0,
  angle: 0,
  opacity: 100,
  isTurnedByStroke: true,
  pen: { lightestSize: 85, lightestOpacity: 50 },
  texture: { picture: 'paint-load', blendMode: 'height', fill: 100, softness: 7, buildUp: 55, scale: 300 },
  subBrushes: [
    { tip: 'acrylic-body', sizeRatio: 1, hardness: 100, opacityRatio: 0.88, angleOffset: 0, sizeJitter: 0, angleJitter: 0, opacityJitter: 0 },
  ],
};

export default acrylicFlat;
