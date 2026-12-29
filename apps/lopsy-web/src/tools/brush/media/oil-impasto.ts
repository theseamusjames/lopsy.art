import type { MediaBrush } from '../media-brushes';

const oilImpasto: MediaBrush = {
  family: 'oil',
  order: 4,
  name: 'Oil Impasto',
  tip: 'oil-impasto-clumps',
  size: 96,
  hardness: 100,
  spacing: 1,
  scatter: 0,
  angle: 0,
  opacity: 100,
  isSmooth: true,
  isTurnedByStroke: true,
  body: 100,
  push: 55,
  tipVariation: 80,
  edgeVariation: 60,
  dryOut: 18,
  dryLook: 25,
  pen: {
    lightestSize: 75, lightestOpacity: 70,
    mousePressure: 75, mouseSpeed: 40, mouseTaper: 25,
  },
  texture: { picture: 'oil-impasto-breaks', blendMode: 'height', fill: 100, softness: 6, isRanked: false, scale: 100, startsAnywhere: true },
};

export default oilImpasto;
