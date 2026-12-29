import type { MediaBrush } from '../media-brushes';

const feltTip: MediaBrush = {
  family: 'marker',
  order: 2,
  name: 'Felt Tip',
  tip: 'felt-bullet',
  size: 18,
  hardness: 100,
  spacing: 4,
  scatter: 0,
  angle: 0,
  opacity: 84,
  isSmooth: true,
  isTurnedByStroke: true,
  fineLines: true,
  tipVariation: 100,
  sizeJitter: 8,
  streakiness: 20,
  pooling: 40,
  liftPooling: 10,
  pen: { lightestSize: 82, lightestOpacity: 86, mousePressure: 62, mouseSpeed: 60 },
  // Soft: the felt lays its ink a little thin on its way, and fuller where it lands.
  texture: { picture: 'felt-soak', blendMode: 'height', fill: 100, softness: 60, scale: 100, isPaper: true, isRanked: false },
};

export default feltTip;
