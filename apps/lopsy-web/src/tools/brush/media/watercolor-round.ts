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
  sizeJitter: 22,
  isSmooth: true,
  isTurnedByStroke: true,
  tipVariation: 50,
  dryOut: 90,
  fade: 5000,
  pooling: 70,
  wetEdge: 80,
  speedSize: 25,
  speedSensitivity: 'low',
  pen: {
    lightestSize: 3, lightestOpacity: 80, flatSize: 140, curve: 95,
    mousePressure: 58, mouseSpeed: 50, mouseTaper: 90,
  },
  texture: { picture: 'watercolor-granules', blendMode: 'multiply', scale: 110, isPaper: true },
};

export default watercolorRound;
