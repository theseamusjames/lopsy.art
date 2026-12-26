import type { MediaBrush } from '../media-brushes';

const paletteKnife: MediaBrush = {
  family: 'oil',
  order: 2,
  name: 'Palette Knife',
  tip: 'knife-edge',
  size: 80,
  hardness: 100,
  spacing: 2,
  scatter: 0,
  angle: 329,
  opacity: 100,
  isSmooth: true,
  pen: { lightestSize: 95, lightestOpacity: 55, isTurnedByPen: true },
  texture: { picture: 'knife-skips', blendMode: 'height', fill: 100, softness: 6, buildUp: 0, scale: 120 },
};

export default paletteKnife;
