import type { MediaBrush } from '../media-brushes';

const sumiBrush: MediaBrush = {
  family: 'pen',
  order: 5,
  name: 'Sumi Brush',
  tip: 'ink-sumi-hairs',
  size: 60,
  hardness: 100,
  spacing: 2,
  scatter: 0,
  angle: 0,
  opacity: 100,
  sizeJitter: 12,
  speedSize: 40,
  speedSensitivity: 'low',
  pen: { lightestSize: 5 },
  // Not the paper's: each stroke starts where the texture is wet, and dries on its way.
  texture: { picture: 'ink-dry-paper', blendMode: 'overlay', scale: 200 },
};

export default sumiBrush;
