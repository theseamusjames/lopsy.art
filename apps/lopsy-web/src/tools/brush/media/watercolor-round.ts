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
  isWash: true,
  tipVariation: 50,
  dryOut: 100,
  fade: 3600,
  dryLook: 90,
  pooling: 80,
  liftPooling: 50,
  wetEdge: 80,
  speedSize: 25,
  speedSensitivity: 'low',
  pen: {
    lightestSize: 30, lightestOpacity: 80, flatSize: 140, curve: 70, isPointed: true,
    mousePressure: 80, mouseSpeed: 60, mouseTaper: 75, mouseTaperLength: 120,
  },
  texture: { picture: 'watercolor-granules', blendMode: 'multiply', scale: 100, isPaper: true },
};

export default watercolorRound;
