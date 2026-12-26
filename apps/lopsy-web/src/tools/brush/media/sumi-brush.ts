import type { MediaBrush } from '../media-brushes';

const sumiBrush: MediaBrush = {
  family: 'pen',
  order: 5,
  name: 'Sumi Brush',
  tip: 'ink-sumi-belly',
  size: 110,
  hardness: 100,
  spacing: 1,
  scatter: 0,
  angle: 0,
  opacity: 100,
  isSmooth: true,
  isTurnedByStroke: true,
  tipVariation: 100,
  sizeJitter: 20,
  speedSize: 30,
  speedSensitivity: 'low',
  dryOut: 12,
  pen: { lightestSize: 45, lightestOpacity: 55, curve: 80, mousePressure: 60, mouseSpeed: 50, mouseTaper: 60 },
  // The tip is a height, and the texture even: how far the pen is pressed is how much of it marks.
  texture: { picture: 'ink-even', blendMode: 'height', fill: 100, softness: 4.5, scale: 100 },
};

export default sumiBrush;
