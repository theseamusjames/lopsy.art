import type { MediaBrush } from '../media-brushes';

const marker: MediaBrush = {
  family: 'marker',
  order: 1,
  name: 'Marker',
  tip: 'marker-bloom',
  size: 54,
  hardness: 100,
  spacing: 2,
  scatter: 0,
  angle: 305,
  opacity: 80,
  isSmooth: true,
  fineLines: true,
  edgeVariation: 6,
  wetEdge: 12,
  pooling: 36,
  liftPooling: 16,
  pen: { lightestSize: 90, mousePressure: 60 },
  // Both tips are heights. This one, the bloom, only reaches the paper where ink gathers.
  texture: { picture: 'ink-even', blendMode: 'height', fill: 100, softness: 20, scale: 100 },
  // The cut felt itself, which marks the same whether it moves or rests.
  subBrushes: [{ tip: 'marker-chisel', sizeRatio: 0.9, hardness: 100, opacityRatio: 0.8, angleOffset: 305, sizeJitter: 0, angleJitter: 0, opacityJitter: 0 }],
};

export default marker;
