import type { MediaBrush } from '../media-brushes';

const inkWash: MediaBrush = {
  family: 'pen',
  order: 6,
  name: 'Ink Wash',
  tip: 'ink-wash-belly',
  size: 72,
  hardness: 100,
  spacing: 1.5,
  scatter: 0,
  angle: 0,
  opacity: 100,
  isSmooth: true,
  isTurnedByStroke: true,
  fineLines: true,
  isWash: true,
  tipVariation: 60,
  sizeJitter: 20,
  speedSize: 25,
  speedSensitivity: 'low',
  // Ink in the point alone: dark where it is set down, and then more and more water.
  pooling: 100,
  fade: 2600,
  wetEdge: 13,
  pen: {
    lightestSize: 8, lightestOpacity: 80, curve: 95, isPointed: true,
    mousePressure: 68, mouseSpeed: 55, mouseTaper: 80, mouseTaperLength: 120,
  },
  texture: { picture: 'ink-wash-pools', blendMode: 'multiply', scale: 250, isPaper: true },
};

export default inkWash;
