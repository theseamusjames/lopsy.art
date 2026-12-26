import type { MediaBrush } from '../media-brushes';

const paletteKnife: MediaBrush = {
  family: 'oil',
  order: 2,
  name: 'Palette Knife',
  tip: 'knife-edge',
  size: 80,
  hardness: 100,
  spacing: 2.2,
  scatter: 0,
  angle: 338,
  opacity: 100,
  opacityJitter: 24,
  isSmooth: true,
  dryOut: 30,
  pen: {
    lightestSize: 95, lightestOpacity: 85, isTurnedByPen: true,
    mousePressure: 80, mouseSpeed: 20, mouseTaper: 10,
  },
  texture: { picture: 'paint-thickness', blendMode: 'overlay', scale: 300 },
};

export default paletteKnife;
