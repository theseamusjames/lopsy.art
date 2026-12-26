import type { MediaBrush } from '../media-brushes';

const watercolorDryBrush: MediaBrush = {
  family: 'watercolor',
  order: 2,
  name: 'Watercolor Dry Brush',
  tip: 'dry-round',
  size: 64,
  hardness: 100,
  spacing: 3,
  scatter: 0,
  angle: 0,
  opacity: 66,
  wetEdge: 15,
  isTurnedByStroke: true,
  pen: { lightestSize: 40, lightestOpacity: 45 },
  texture: { picture: 'paper-rough', blendMode: 'height', fill: 100, softness: 30, buildUp: 60, scale: 100, isPaper: true },
};

export default watercolorDryBrush;
