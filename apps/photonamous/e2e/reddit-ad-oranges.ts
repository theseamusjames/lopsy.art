/**
 * The first Reddit ad: one real edit of DSCF9246.RAF, oranges and
 * persimmons at a market stall (reddit-ad-film.ts says what a film is).
 */
import type { Crop, Film, Step } from './reddit-ad-film';

/** The crop, normalized to the photo (5152 × 7728 as framed): the stored edit's. Its shape is the photo's, so the Original ratio holds it. */
const CROP: Crop = { x: 0.082308, y: 0.368553, width: 0.42161, height: 0.42161 };

const STEPS: readonly Step[] = [
  { kind: 'crop' },
  // White balance: warmer.
  { kind: 'group', group: 'Color' },
  { kind: 'open', tool: 'White balance' },
  { kind: 'slide', tool: 'White balance', label: 'Temperature', to: 41, via: [62] },
  { kind: 'fold', tool: 'White balance' },
  // Tone, first pass.
  { kind: 'group', group: 'Light' },
  { kind: 'open', tool: 'Tone' },
  { kind: 'slide', tool: 'Tone', label: 'Contrast', to: 12, via: [20] },
  { kind: 'slide', tool: 'Tone', label: 'Shadows', to: -35, via: [-48] },
  { kind: 'slide', tool: 'Tone', label: 'Whites', to: 30 },
  { kind: 'slide', tool: 'Tone', label: 'Blacks', to: -7, via: [-15] },
  { kind: 'fold', tool: 'Tone' },
  // Vibrance, too far.
  { kind: 'group', group: 'Color' },
  { kind: 'open', tool: 'Vibrance & saturation' },
  { kind: 'slide', tool: 'Vibrance & saturation', label: 'Vibrance', to: 45 },
  { kind: 'fold', tool: 'Vibrance & saturation' },
  // Tone, second pass.
  { kind: 'group', group: 'Light' },
  { kind: 'open', tool: 'Tone' },
  { kind: 'slide', tool: 'Tone', label: 'Shadows', to: -22 },
  { kind: 'slide', tool: 'Tone', label: 'Whites', to: 37 },
  { kind: 'slide', tool: 'Tone', label: 'Highlights', to: 2, via: [-12] },
  { kind: 'fold', tool: 'Tone' },
  // Colour grading: green-gold shadows, warm midtones, brighter highlights.
  { kind: 'group', group: 'Color' },
  { kind: 'open', tool: 'Color Grading' },
  { kind: 'pick', tool: 'Color Grading', label: 'Shadows color', hue: 117.6, saturation: 18, via: { x: 0.45, y: 0.6 } },
  { kind: 'tab', tool: 'Color Grading', tab: 'Midtones' },
  { kind: 'pick', tool: 'Color Grading', label: 'Midtones color', hue: 42.7, saturation: 32, via: { x: 0.2, y: 0.5 } },
  { kind: 'tab', tool: 'Color Grading', tab: 'Highlights' },
  { kind: 'slide', tool: 'Color Grading', label: 'Luminance', to: 29, via: [40] },
  { kind: 'fold', tool: 'Color Grading' },
  // Local contrast.
  { kind: 'group', group: 'Detail' },
  { kind: 'open', tool: 'Local contrast' },
  { kind: 'slide', tool: 'Local contrast', label: 'Large details', to: 75, via: [90] },
  { kind: 'slide', tool: 'Local contrast', label: 'Small details', to: 60 },
  { kind: 'slide', tool: 'Local contrast', label: 'Haze', to: -33, via: [-20] },
  { kind: 'fold', tool: 'Local contrast' },
  // No sharpening at the photo's default: off.
  { kind: 'open', tool: 'Sharpening' },
  { kind: 'slide', tool: 'Sharpening', label: 'Sharpen', to: 0 },
  { kind: 'slide', tool: 'Sharpening', label: 'Radius', to: 0.5 },
  { kind: 'fold', tool: 'Sharpening' },
  // Vibrance back down.
  { kind: 'group', group: 'Color' },
  { kind: 'open', tool: 'Vibrance & saturation' },
  { kind: 'slide', tool: 'Vibrance & saturation', label: 'Vibrance', to: 34 },
  { kind: 'fold', tool: 'Vibrance & saturation' },
  // The last touch, from Starred, where the film ends.
  { kind: 'group', group: 'Starred' },
  { kind: 'open', tool: 'Tone' },
  { kind: 'slide', tool: 'Tone', label: 'Shadows', to: -26 },
  { kind: 'fold', tool: 'Tone' },
  { kind: 'rest' },
];

export const oranges: Film = {
  name: 'oranges',
  photo: 'dscf9246-de987786',
  fileName: 'DSCF9246.RAF',
  // The tools Seamus has starred, in his order.
  stars: ['vibrance', 'colorGrading', 'localContrast', 'tone'],
  crop: CROP,
  seconds: 9,
  ending: 'hold',
  steps: STEPS,
  expected: {
    'framing.crop': CROP,
    'whiteBalance.mode': 'custom',
    'whiteBalance.temperature': 41,
    'tone.contrast': 12,
    'tone.highlights': 2,
    'tone.shadows': -26,
    'tone.whites': 37,
    'tone.blacks': -7,
    'color.vibrance': 34,
    'colorGrading.shadows.hue': 117.6,
    'colorGrading.shadows.saturation': 18,
    'colorGrading.midtones.hue': 42.7,
    'colorGrading.midtones.saturation': 32,
    'colorGrading.highlights.luminance': 29,
    'localContrast.large': 75,
    'localContrast.small': 60,
    'localContrast.haze': -33,
    'sharpness.amount': 0,
    'sharpness.radius': 0.5,
  },
};
