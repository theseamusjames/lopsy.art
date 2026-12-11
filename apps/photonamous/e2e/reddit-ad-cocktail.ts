/**
 * The second Reddit ad: the edit of DSCF8078.RAF (the drink) that the start
 * screen's trailer replays, demo-reel-edit.json (reddit-ad-film.ts says what
 * a film is).
 *
 * That edit's History has 41 steps. The session here is shorter and in the
 * order a person works (crop, light, colour, detail, finish) and ends on
 * exactly the recipe the 41 steps make: nudges of one slider in a row are
 * one sweep (`via`), and the tries the History takes back are kept, some
 * as a sweep out and back, the rest revised later with other steps between
 * (Highlights, the curves, the midtones' colour, Temperature).
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Crop, Film, Step } from './reddit-ad-film';

const here = dirname(fileURLToPath(import.meta.url));

/** The trailer's edit: its History, step by step, as [label, changes]. */
const EDIT = JSON.parse(readFileSync(join(here, 'demo-reel-edit.json'), 'utf8')) as { photo: string; steps: [string, Record<string, unknown>][] };

/** The finished edit: every step's changes, merged in order. */
const FINISHED: Readonly<Record<string, unknown>> = Object.assign({}, ...EDIT.steps.map(([, changes]) => changes));

/** The edit's crop, normalized to the photo (5152 × 7728 as framed): the top left kept, at the photo's own shape. */
const CROP = FINISHED['framing.crop'] as Crop;

/** Where the colour field is pressed for a colour, as fractions of the field. */
const fieldAt = (hue: number, saturation: number) => ({ x: hue / 360, y: 1 - saturation / 100 });

const STEPS: readonly Step[] = [
  { kind: 'crop' },
  // Light: the highlights up a little (History 21-24), the blacks tried darker and put back (19, 20).
  { kind: 'group', group: 'Light' },
  { kind: 'open', tool: 'Tone' },
  { kind: 'slide', tool: 'Tone', label: 'Highlights', to: 24, via: [14] },
  { kind: 'slide', tool: 'Tone', label: 'Blacks', to: 0, via: [-5] },
  { kind: 'fold', tool: 'Tone' },
  // Curves: a lift in the midtones (15), a red curve tried and taken away (17, 18).
  { kind: 'open', tool: 'Curves' },
  { kind: 'curve', tool: 'Curves', label: 'Luminance curve', at: { x: 0.5315, y: 0.5315 }, to: { x: 0.5315, y: 0.6462 } },
  { kind: 'tab', tool: 'Curves', tab: 'Red' },
  { kind: 'curve', tool: 'Curves', label: 'Red curve', at: { x: 0.5222, y: 0.5222 }, to: { x: 0.5222, y: 0.7016 } },
  { kind: 'uncurve', tool: 'Curves', label: 'Red curve', at: { x: 0.5222, y: 0.7016 } },
  { kind: 'tab', tool: 'Curves', tab: 'Luminance' },
  { kind: 'fold', tool: 'Curves' },
  // White balance: cooler (37), and a little magenta (28).
  { kind: 'group', group: 'Color' },
  { kind: 'open', tool: 'White balance' },
  { kind: 'slide', tool: 'White balance', label: 'Temperature', to: -28 },
  { kind: 'slide', tool: 'White balance', label: 'Tint', to: 13 },
  { kind: 'fold', tool: 'White balance' },
  // Colour grading: green shadows tried, then blue (0-4, 6), darker (5); a teal in the midtones (29-33).
  { kind: 'open', tool: 'Color Grading' },
  { kind: 'tab', tool: 'Color Grading', tab: 'Shadows' },
  { kind: 'pick', tool: 'Color Grading', label: 'Shadows color', hue: 215, saturation: 19, via: fieldAt(100, 36) },
  { kind: 'slide', tool: 'Color Grading', label: 'Luminance', to: -22 },
  { kind: 'tab', tool: 'Color Grading', tab: 'Midtones' },
  { kind: 'pick', tool: 'Color Grading', label: 'Midtones color', hue: 186, saturation: 43, via: fieldAt(72, 66), loose: true },
  { kind: 'fold', tool: 'Color Grading' },
  // Detail: large details tried and put back (7, 8), small details (9, 10), haze (11).
  { kind: 'group', group: 'Detail' },
  { kind: 'open', tool: 'Local contrast' },
  { kind: 'slide', tool: 'Local contrast', label: 'Large details', to: 0, via: [11] },
  { kind: 'slide', tool: 'Local contrast', label: 'Small details', to: 31, via: [20] },
  { kind: 'slide', tool: 'Local contrast', label: 'Haze', to: 10 },
  { kind: 'fold', tool: 'Local contrast' },
  // Finish: the vignette (12-14).
  { kind: 'group', group: 'Finish' },
  { kind: 'open', tool: 'Vignette' },
  { kind: 'slide', tool: 'Vignette', label: 'Vignette', to: 53 },
  { kind: 'slide', tool: 'Vignette', label: 'Midpoint', to: 40 },
  { kind: 'slide', tool: 'Vignette', label: 'Roundness', to: 45 },
  { kind: 'fold', tool: 'Vignette' },
  // Back to the light: the highlights all the way up, down, and back to none (25-27); the midtone lift taken away (16).
  { kind: 'group', group: 'Light' },
  { kind: 'open', tool: 'Tone' },
  { kind: 'slide', tool: 'Tone', label: 'Highlights', to: 0, via: [100, 29] },
  { kind: 'fold', tool: 'Tone' },
  { kind: 'open', tool: 'Curves' },
  { kind: 'uncurve', tool: 'Curves', label: 'Luminance curve', at: { x: 0.5315, y: 0.6462 } },
  { kind: 'fold', tool: 'Curves' },
  // The last touches, from Starred, where the film ends: the teal taken out of the midtones, which go a
  // little brighter (34-36), and the temperature tried at the camera's and settled between (38, 39).
  { kind: 'group', group: 'Starred' },
  { kind: 'open', tool: 'Color Grading' },
  { kind: 'tab', tool: 'Color Grading', tab: 'Midtones' },
  { kind: 'pick', tool: 'Color Grading', label: 'Midtones color', hue: 0, saturation: 0, via: fieldAt(186, 43) },
  { kind: 'slide', tool: 'Color Grading', label: 'Luminance', to: 16 },
  { kind: 'fold', tool: 'Color Grading' },
  { kind: 'open', tool: 'White balance' },
  { kind: 'slide', tool: 'White balance', label: 'Temperature', to: -22, via: [0] },
  { kind: 'fold', tool: 'White balance' },
  { kind: 'rest' },
];

export const cocktail: Film = {
  name: 'cocktail',
  photo: 'dscf8078-904184e4',
  fileName: EDIT.photo,
  // The tools the finished edit uses (the curves and Tone end where they began).
  stars: ['whiteBalance', 'colorGrading', 'localContrast', 'vignette'],
  crop: CROP,
  seconds: 8,
  ending: 'split',
  steps: STEPS,
  expected: FINISHED,
};
