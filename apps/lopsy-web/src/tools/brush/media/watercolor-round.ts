import type { MediaBrush } from '../media-brushes';

const watercolorRound: MediaBrush = {
  family: 'watercolor',
  order: 3,
  name: 'Watercolor Round',
  tip: 'watercolor-belly',
  size: 80,
  hardness: 100,
  spacing: 2,
  scatter: 0,
  angle: 0,
  opacity: 90,
  sizeJitter: 16,
  wetEdge: 80,
  isSmooth: true,
  isTurnedByStroke: true,
  speedSize: 25,
  speedSensitivity: 'low',
  pooling: 70,
  tipVariation: 50,
  pen: { lightestSize: 4, lightestOpacity: 80, flatSize: 140 },
  texture: { picture: 'watercolor-granules', blendMode: 'multiply', scale: 120, isPaper: true },
};

export default watercolorRound;
