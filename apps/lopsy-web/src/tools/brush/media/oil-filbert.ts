import type { MediaBrush } from '../media-brushes';

const oilFilbert: MediaBrush = {
  family: 'oil',
  order: 3,
  name: 'Oil Filbert',
  tip: 'oil-filbert-soft',
  size: 72,
  hardness: 100,
  spacing: 2,
  scatter: 0,
  angle: 0,
  opacity: 94,
  isSmooth: true,
  isTurnedByStroke: true,
  body: 18,
  push: 10,
  tipVariation: 45,
  isWash: true,
  dryOut: 60,
  dryLook: 40,
  streakiness: 22,
  pen: {
    lightestSize: 68, lightestOpacity: 55,
    mousePressure: 75, mouseSpeed: 35, mouseTaper: 45,
  },
  texture: { picture: 'paint-thickness', blendMode: 'multiply', scale: 300, startsAnywhere: true },
};

export default oilFilbert;
