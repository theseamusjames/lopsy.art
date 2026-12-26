import type { MediaBrush } from '../media-brushes';

const paletteKnife: MediaBrush = {
  family: 'oil',
  order: 2,
  name: 'Palette Knife',
  tip: 'knife-edge',
  size: 80,
  hardness: 100,
  spacing: 1.5,
  scatter: 0,
  angle: 329,
  opacity: 100,
  isSmooth: true,
  dryOut: 16,
  pen: {
    lightestSize: 95, lightestOpacity: 85, isTurnedByPen: true,
    mousePressure: 75, mouseSpeed: 20, mouseTaper: 10,
  },
  texture: { picture: 'paint-thickness', blendMode: 'overlay', scale: 300 },
};

export default paletteKnife;
