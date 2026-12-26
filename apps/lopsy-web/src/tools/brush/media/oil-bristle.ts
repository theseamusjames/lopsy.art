import type { MediaBrush } from '../media-brushes';

const oilBristle: MediaBrush = {
  family: 'oil',
  order: 1,
  name: 'Oil Bristle',
  tip: 'oil-bristle',
  size: 66,
  hardness: 100,
  spacing: 3,
  scatter: 0,
  angle: 0,
  opacity: 100,
  isTurnedByStroke: true,
  pen: { lightestSize: 60, lightestOpacity: 45 },
  texture: { picture: 'paint-load', blendMode: 'height', fill: 100, softness: 7, buildUp: 55, scale: 300 },
  subBrushes: [
    { tip: 'oil-body', sizeRatio: 1, hardness: 100, opacityRatio: 0.74, angleOffset: 0, sizeJitter: 0, angleJitter: 0, opacityJitter: 0 },
  ],
};

export default oilBristle;
