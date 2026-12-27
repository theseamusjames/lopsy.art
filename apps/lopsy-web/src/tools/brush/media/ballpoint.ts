import type { MediaBrush } from '../media-brushes';

const ballpoint: MediaBrush = {
  family: 'pen',
  order: 7,
  name: 'Ballpoint',
  tip: 'ballpoint-ball',
  size: 3.6,
  hardness: 100,
  spacing: 8,
  scatter: 0,
  angle: 0,
  opacity: 86,
  isSmooth: true,
  fineLines: true,
  sizeJitter: 6,
  pooling: 45,
  pen: { lightestSize: 72, lightestOpacity: 48, curve: 75, mousePressure: 40, mouseSpeed: 90, mouseTaper: 60, mouseTaperLength: 400 },
  // How well the ball is inked, which is the pen's own and not the paper's: soft, so that a light line pales before it skips.
  texture: { picture: 'ballpoint-flow', blendMode: 'height', fill: 100, softness: 46, scale: 100, isRanked: false, startsAnywhere: true },
};

export default ballpoint;
