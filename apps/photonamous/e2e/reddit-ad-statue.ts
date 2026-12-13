/**
 * The third Reddit ad: Seamus's edit of DSCF9222.RAF in the public
 * playground, a statue in a park under autumn trees (reddit-ad-film.ts says
 * what a film is).
 *
 * Unlike the other two, the session is his History replayed step for step:
 * reddit-ad-statue-edit.json holds its 48 entries, read from the browser
 * profile he made the edit in, and each becomes one step here, in order, by
 * the control that makes it (a slider dragged, a preset or the profile
 * chosen, the crop drawn, a curve's point added, moved or taken away). His
 * tries are kept (Contrast to −65 and back by Punchy, Saturation to −37, a
 * point added and taken away). Between them come only what a hand does
 * that History does not record: the rail's groups, Color by hue's tabs, the
 * left column opened for the presets and folded after. The recorder reads
 * the History back and compares it with his, entry by entry.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Crop, Film, Group, Step } from './reddit-ad-film';
import type { Point } from './screen-recording';

const here = dirname(fileURLToPath(import.meta.url));
const DATA = 'reddit-ad-statue-edit.json';

type Fields = Readonly<Record<string, unknown>>;
/** His History, as read from his browser profile: [index, label, the recipe paths the step wrote]. */
const EDIT = JSON.parse(readFileSync(join(here, DATA), 'utf8')) as {
  photo: { fileName: string; playgroundFileId: string };
  editColumn: Record<string, string>;
  entries: [number, string, Fields][];
};

/** The finished edit: every entry's writes, merged in order. */
const FINISHED: Fields = Object.assign({}, ...EDIT.entries.map(([, , fields]) => fields));

/** A slider's tool, its label, and the rail's group that shows it, by the recipe path it writes. */
function sliderOf(path: string): { tool: string; label: string; group: Group; tab?: string } {
  const [head, a, b] = path.split('.');
  const words: Record<string, string> = { large: 'Large details', small: 'Small details', haze: 'Haze' };
  const title = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
  switch (head) {
    case 'tone':
      return { tool: 'Tone', label: title(a!), group: 'Light' };
    case 'color':
      return { tool: 'Vibrance & saturation', label: title(a!), group: 'Color' };
    case 'whiteBalance':
      return { tool: 'White balance', label: title(a!), group: 'Color' };
    case 'colorByHue':
      return { tool: 'Color by hue', label: title(a!), group: 'Color', tab: title(b!) };
    case 'localContrast':
      return { tool: 'Local contrast', label: words[a!]!, group: 'Detail' };
    default:
      throw new Error(`No slider for ${path}`);
  }
}

type CurvePoint = { readonly x: number; readonly y: number };
const STRAIGHT: readonly CurvePoint[] = [
  { x: 0, y: 0 },
  { x: 1, y: 1 },
];
/** Keeps a press inside the drawing: its edges are the box's, and the bottom and right ones belong to what is under it. */
const inside = (p: Point): Point => ({ x: Math.min(0.994, Math.max(0.006, p.x)), y: Math.min(0.994, Math.max(0.006, p.y)) });

/** The curve step one entry makes: the point it adds (pressed on the line), moves or takes away. */
function curveStep(before: readonly CurvePoint[], after: readonly CurvePoint[], entry: number): Step {
  const same = (p: CurvePoint, q: CurvePoint) => p.x === q.x && p.y === q.y;
  const base = { tool: 'Curves', label: 'Luminance curve', entry } as const;
  if (after.length === before.length + 1) {
    const added = after.find((p) => !before.some((q) => same(p, q)))!;
    return { kind: 'curve', ...base, at: { x: added.x, y: added.y }, to: added, onLine: true };
  }
  if (after.length === before.length - 1) {
    const gone = before.find((p) => !after.some((q) => same(p, q)))!;
    return { kind: 'uncurve', ...base, at: gone };
  }
  const index = before.findIndex((p, i) => !same(p, after[i]!));
  if (index < 0 || before.some((p, i) => i !== index && !same(p, after[i]!))) throw new Error(`Entry ${entry} moves more than one point`);
  return { kind: 'curve', ...base, at: inside(before[index]!), to: after[index]! };
}

/** The group the rail shows when the film opens: his, as the Edit column remembers it. */
const GROUP_NAMES: Readonly<Record<string, Group>> = { starred: 'Starred', light: 'Light', color: 'Color', detail: 'Detail', finish: 'Finish' };
const OPENING_GROUP = GROUP_NAMES[EDIT.editColumn['photonamous.edit-group'] ?? 'starred'] ?? 'Starred';

/** The left column is open from his first preset to just after his second (the profile is chosen between). */
const PRESETS_OPEN_FROM = 4;
const PRESETS_OPEN_TO = 8;

function buildSteps(): Step[] {
  const steps: Step[] = [];
  let group: Group = OPENING_GROUP;
  const tabs = new Map<string, string>();
  let curve: readonly CurvePoint[] = STRAIGHT;
  const toGroup = (next: Group) => {
    if (next === group) return;
    steps.push({ kind: 'group', group: next });
    group = next;
  };
  for (const [entry, label, fields] of EDIT.entries) {
    if (entry === PRESETS_OPEN_FROM) steps.push({ kind: 'presets', open: true });
    const paths = Object.keys(fields);
    if (label.startsWith('Preset: ')) {
      steps.push({ kind: 'preset', name: label.slice('Preset: '.length), entry });
    } else if (label.startsWith('Profile: ')) {
      toGroup('Color');
      steps.push({ kind: 'profile', name: label.slice('Profile: '.length), entry });
    } else if (label === 'Crop') {
      steps.push({ kind: 'crop', entry });
    } else if (paths.length === 1 && paths[0] === 'curves.luminance') {
      toGroup('Light');
      const after = fields['curves.luminance'] as CurvePoint[];
      steps.push(curveStep(curve, after, entry));
      curve = after;
    } else {
      // A slider: the one path it wrote that is not the white balance's mode (Temperature sets Custom with it).
      const path = paths.find((p) => p !== 'whiteBalance.mode');
      if (!path || typeof fields[path] !== 'number') throw new Error(`Entry ${entry} (${label}) is not a slider`);
      const slider = sliderOf(path);
      toGroup(slider.group);
      if (slider.tab && tabs.get(slider.tool) !== slider.tab) {
        steps.push({ kind: 'tab', tool: slider.tool, tab: slider.tab });
        tabs.set(slider.tool, slider.tab);
      }
      steps.push({ kind: 'slide', tool: slider.tool, label: slider.label, to: fields[path] as number, entry });
    }
    if (entry === PRESETS_OPEN_TO) steps.push({ kind: 'presets', open: false });
  }
  steps.push({ kind: 'rest' });
  return steps;
}

export const statue: Film = {
  name: 'statue',
  photo: EDIT.photo.playgroundFileId.replace(/^playground:|:original$/g, ''),
  fileName: EDIT.photo.fileName,
  stars: JSON.parse(EDIT.editColumn['photonamous.edit-stars'] ?? '[]') as string[],
  crop: FINISHED['framing.crop'] as Crop,
  // 48 steps in a little more than the cocktail's 8 s (about 15 s with the ending): the curves' small moves
  // and the crop are dragged quicker than the recorder's own, so the sliders keep their share of the time.
  seconds: 8.5,
  pace: { curve: 0.5, crop: 0.6 },
  ending: 'split',
  steps: buildSteps(),
  expected: FINISHED,
  editColumn: EDIT.editColumn,
  history: EDIT.entries.map(([, label, fields]) => [label, fields] as const),
  // On the zoom bar's empty middle, between Full and the eye: the column is full of his open tools.
  rest: { fromRight: 520, fromBottom: 18 },
  dataFiles: [DATA],
};
