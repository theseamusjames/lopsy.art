import type { MediaBrush } from '../media-brushes';

const calligraphyNib: MediaBrush = {
  family: 'pen',
  order: 4,
  name: 'Calligraphy Nib',
  tip: 'ink-chisel-nib',
  size: 25,
  hardness: 100,
  spacing: 2,
  scatter: 0,
  angle: 320,
  opacity: 100,
  isSmooth: true,
  edgeVariation: 15,
  pen: { lightestSize: 88, mousePressure: 60 },
  // The tip is a height, and the texture even: its corners stay sharp at any size.
  texture: { picture: 'ink-even', blendMode: 'height', fill: 100, softness: 20, scale: 100 },
};

export default calligraphyNib;
