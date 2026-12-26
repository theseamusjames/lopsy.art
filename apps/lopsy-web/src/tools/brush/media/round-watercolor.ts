import type { MediaBrush } from '../media-brushes';

const roundWatercolor: MediaBrush = {
  family: 'watercolor',
  order: 1,
  name: 'Round Watercolor',
  tip: 'wash-round',
  size: 64,
  hardness: 100,
  spacing: 4,
  scatter: 1,
  angle: 0,
  opacity: 44,
  sizeJitter: 24,
  angleJitter: 100,
  opacityJitter: 45,
  speedSize: 35,
  speedSensitivity: 'low',
  texture: { picture: 'paper-cold-press', blendMode: 'multiply', scale: 100 },
};

export default roundWatercolor;
