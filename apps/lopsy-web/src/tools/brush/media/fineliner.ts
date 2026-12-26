import type { MediaBrush } from '../media-brushes';

const fineliner: MediaBrush = {
  family: 'pen',
  order: 1,
  name: 'Fineliner',
  tip: null,
  size: 3.8,
  hardness: 30,
  spacing: 10,
  scatter: 0,
  angle: 0,
  opacity: 100,
  isSmooth: true,
  sizeJitter: 5,
  pooling: 25,
  pen: { lightestSize: 95, mousePressure: 60 },
  // Even, and soft: what is pressed less where no ink has gathered is as black, and a little thinner.
  texture: { picture: 'ink-even', blendMode: 'height', fill: 100, softness: 100, scale: 100 },
};

export default fineliner;
