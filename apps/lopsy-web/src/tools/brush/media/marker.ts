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
  sizeJitter: 4,
  angleJitter: 1.5,
  pen: { lightestSize: 90 },
  // Not the paper's: more dye goes in where a stroke starts.
  texture: { picture: 'marker-pool', blendMode: 'multiply', scale: 300 },
};

export default marker;
