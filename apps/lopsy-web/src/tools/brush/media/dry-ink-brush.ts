import type { MediaBrush } from '../media-brushes';

const dryInkBrush: MediaBrush = {
  family: 'pen',
  order: 8,
  name: 'Dry Ink Brush',
  tip: 'ink-dry-hairs',
  size: 54,
  hardness: 100,
  spacing: 3,
  scatter: 0,
  angle: 0,
  opacity: 100,
  isSmooth: true,
  isTurnedByStroke: true,
  fineLines: true,
  tipVariation: 100,
  edgeVariation: 45,
  sizeJitter: 24,
  fade: 4400,
  dryOut: 28,
  pen: { lightestSize: 42, lightestOpacity: 50, curve: 100, mousePressure: 52, mouseSpeed: 70, mouseTaper: 45, mouseTaperLength: 90 },
  // It fades, and by height that is fewer hairs and not paler ones: a dark landing that opens as the ink goes.
  texture: { picture: 'ink-dry-tooth', blendMode: 'height', fill: 100, softness: 13, scale: 100, isPaper: true, isRanked: false, buildUp: 15 },
};

export default dryInkBrush;
