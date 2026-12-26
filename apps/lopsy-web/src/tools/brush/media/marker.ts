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
  opacity: 76,
  isSmooth: true,
  sizeJitter: 4,
  angleJitter: 1.5,
  pooling: 60,
  pen: { lightestSize: 90 },
};

export default marker;
