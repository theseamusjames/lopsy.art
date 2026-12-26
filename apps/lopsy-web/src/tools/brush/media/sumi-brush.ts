import type { MediaBrush } from '../media-brushes';

const sumiBrush: MediaBrush = {
  family: 'pen',
  order: 5,
  name: 'Sumi Brush',
  tip: 'ink-sumi-belly',
  size: 56,
  hardness: 100,
  spacing: 2,
  scatter: 0,
  angle: 0,
  opacity: 100,
  isSmooth: true,
  isTurnedByStroke: true,
  sizeJitter: 12,
  speedSize: 60,
  speedSensitivity: 'low',
  dryOut: 15,
  pen: { lightestSize: 3, curve: 90 },
  // The paper only roughens the edge, and breaks up the streaks of a brush that runs dry.
  texture: { picture: 'ink-soft-paper', blendMode: 'height', fill: 100, softness: 30, scale: 80 },
};

export default sumiBrush;
