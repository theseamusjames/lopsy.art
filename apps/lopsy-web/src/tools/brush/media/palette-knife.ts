import type { MediaBrush } from '../media-brushes';

const paletteKnife: MediaBrush = {
  family: 'oil',
  order: 2,
  name: 'Palette Knife',
  tip: 'knife-edge',
  size: 80,
  hardness: 100,
  spacing: 1.4,
  scatter: 0,
  angle: 338,
  opacity: 100,
  opacityJitter: 13,
  isSmooth: true,
  body: 60,
  push: 80,
  edgeVariation: 50,
  dryOut: 30,
  dryLook: 90,
  pen: {
    lightestSize: 95, lightestOpacity: 85, isTurnedByPen: true,
    mousePressure: 80, mouseSpeed: 20, mouseTaper: 10, mouseTurns: true, mouseAngle: 22,
  },
  texture: { picture: 'paint-thickness', blendMode: 'overlay', scale: 300, startsAnywhere: true },
};

export default paletteKnife;
