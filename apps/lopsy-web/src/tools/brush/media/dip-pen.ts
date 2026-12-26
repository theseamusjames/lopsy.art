import type { MediaBrush } from '../media-brushes';

const dipPen: MediaBrush = {
  family: 'pen',
  order: 2,
  name: 'Dip Pen',
  tip: null,
  size: 9,
  hardness: 72,
  spacing: 5,
  scatter: 0,
  angle: 0,
  opacity: 100,
  sizeJitter: 20,
  speedSize: 100,
  speedSensitivity: 'med',
  pen: { lightestSize: 6 },
};

export default dipPen;
