import type { MediaBrush } from '../media-brushes';

const sumiBrush: MediaBrush = {
  family: 'pen',
  order: 5,
  name: 'Sumi Brush',
  tip: 'ink-sumi-belly',
  size: 68,
  hardness: 100,
  spacing: 2,
  scatter: 0,
  angle: 0,
  opacity: 100,
  isSmooth: true,
  isTurnedByStroke: true,
  fineLines: true,
  tipVariation: 100,
  edgeVariation: 8,
  sizeJitter: 20,
  speedSize: 30,
  speedSensitivity: 'low',
  dryOut: 17,
  pen: { lightestSize: 45, lightestOpacity: 55, curve: 90, isPointed: true, mousePressure: 50, mouseSpeed: 75, mouseTaper: 100, mouseTaperLength: 90 },
  // The tip is a height, and the texture even: how far the pen is pressed is how much of it marks.
  texture: { picture: 'ink-even', blendMode: 'height', fill: 100, softness: 2.8, scale: 100 },
};

export default sumiBrush;
