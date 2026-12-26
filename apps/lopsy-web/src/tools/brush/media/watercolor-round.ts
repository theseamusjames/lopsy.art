import type { MediaBrush } from '../media-brushes';

const watercolorRound: MediaBrush = {
  family: 'watercolor',
  order: 3,
  name: 'Watercolor Round',
  tip: 'watercolor-belly',
  size: 80,
  hardness: 100,
  spacing: 2,
  scatter: 0.6,
  angle: 0,
  opacity: 90,
  sizeJitter: 28,
  isSmooth: true,
  isTurnedByStroke: true,
  tipVariation: 50,
  dryOut: 44,
  fade: 5000,
  pooling: 80,
  wetEdge: 80,
  speedSize: 25,
  speedSensitivity: 'low',
  pen: {
    lightestSize: 2, lightestOpacity: 80, flatSize: 140, curve: 50,
    mousePressure: 72, mouseSpeed: 60, mouseTaper: 40,
  },
  texture: { picture: 'watercolor-granules', blendMode: 'multiply', scale: 100, isPaper: true },
};

export default watercolorRound;
