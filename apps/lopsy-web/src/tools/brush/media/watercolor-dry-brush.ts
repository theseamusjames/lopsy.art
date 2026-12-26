import type { MediaBrush } from '../media-brushes';

const watercolorDryBrush: MediaBrush = {
  family: 'watercolor',
  order: 2,
  name: 'Watercolor Dry Brush',
  tip: 'dry-round',
  size: 64,
  hardness: 100,
  spacing: 1.5,
  scatter: 0,
  angle: 0,
  opacity: 66,
  wetEdge: 15,
  isSmooth: true,
  isTurnedByStroke: true,
  dryOut: 17,
  tipVariation: 100,
  pen: { lightestSize: 40, lightestOpacity: 45 },
  texture: { picture: 'paper-rough', blendMode: 'height', fill: 92, softness: 30, buildUp: 60, scale: 90, isPaper: true },
};

export default watercolorDryBrush;
