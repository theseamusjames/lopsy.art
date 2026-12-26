import type { MediaBrush } from '../media-brushes';

const marker: MediaBrush = {
  family: 'marker',
  order: 1,
  name: 'Marker',
  tip: 'marker-chisel',
  size: 48,
  hardness: 100,
  spacing: 2,
  scatter: 0,
  angle: 305,
  opacity: 74,
  isSmooth: true,
  sizeJitter: 4,
  pooling: 45,
  pen: { lightestSize: 90, mousePressure: 60 },
};

export default marker;
