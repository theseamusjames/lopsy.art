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
  angle: 0,
  opacity: 100,
  isTurnedByStroke: true,
  pen: { lightestSize: 92, lightestOpacity: 50 },
  texture: { picture: 'knife-skips', blendMode: 'height', fill: 100, softness: 5, buildUp: 60, scale: 240 },
  subBrushes: [
    { tip: 'knife-slab', sizeRatio: 1, hardness: 100, opacityRatio: 0.86, angleOffset: 0, sizeJitter: 0, angleJitter: 0, opacityJitter: 0 },
  ],
};

export default paletteKnife;
