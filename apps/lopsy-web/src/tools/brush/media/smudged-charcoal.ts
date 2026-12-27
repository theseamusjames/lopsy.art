import type { MediaBrush } from '../media-brushes';

const smudgedCharcoal: MediaBrush = {
  family: 'charcoal',
  order: 3,
  name: 'Smudged Charcoal',
  tip: 'charcoal-finger',
  size: 68,
  hardness: 100,
  spacing: 1.5,
  scatter: 0,
  angle: 0,
  isTurnedByStroke: true,
  isSmooth: true,
  opacity: 66,
  tipVariation: 100,
  edgeVariation: 30,
  streakiness: 6,
  speedSize: 8,
  speedSensitivity: 'low',
  pen: {
    lightestSize: 62, lightestOpacity: 12, flatSize: 140,
    mousePressure: 50, mouseSpeed: 20, mouseTaper: 85, mouseTaperLength: 120,
  },
  texture: {
    picture: 'charcoal-rubbed', blendMode: 'overlay', scale: 100, isPaper: true,
  },
};

export default smudgedCharcoal;
