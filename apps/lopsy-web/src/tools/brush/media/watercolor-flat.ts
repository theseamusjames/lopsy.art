import type { MediaBrush } from '../media-brushes';

const watercolorFlat: MediaBrush = {
  family: 'watercolor',
  order: 5,
  name: 'Watercolor Flat',
  tip: 'watercolor-hake',
  size: 100,
  hardness: 100,
  spacing: 1.2,
  scatter: 0,
  angle: 335,
  opacity: 46,
  isSmooth: true,
  isWash: true,
  fade: 5000,
  pooling: 12,
  liftPooling: 30,
  wetEdge: 70,
  edgeVariation: 45,
  streakiness: 30,
  dryOut: 52,
  dryLook: 90,
  pen: {
    lightestSize: 88, lightestOpacity: 72,
    mousePressure: 82, mouseSpeed: 45,
  },
  texture: { picture: 'watercolor-sheet', blendMode: 'height', fill: 100, softness: 62, isRanked: false, scale: 75, isPaper: true },
};

export default watercolorFlat;
