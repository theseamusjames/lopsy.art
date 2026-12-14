/**
 * The third Reddit ad: Seamus's edit of DSCF9222.RAF in the public
 * playground, a statue in a park under autumn trees (reddit-ad-film.ts says
 * what a film is).
 *
 * Unlike the other two, the session is his History replayed step for step:
 * reddit-ad-statue-edit.json holds its 48 entries, read from the browser
 * profile he made the edit in, and each becomes one step here, in order, by
 * the control that makes it (a slider dragged, the profile chosen, the crop
 * drawn, a curve's point added, moved or taken away). His tries are kept
 * (Contrast to −65 and back, Saturation to −37, a point added and taken
 * away). Between them come only what a hand does that History does not
 * record: the rail's groups and Color by hue's tabs.
 *
 * His two presets (Punchy, Warm) are only in the left column, which the
 * frame leaves out, so by default each is set slider by slider, one step a
 * value (Punchy's eight, Warm's three), and the left column stays folded.
 * `REDDIT_AD_STATUE_PRESETS=click` records them as he made them instead: the
 * left column opened for Punchy, folded after Warm, its files named
 * `-presets`. The recorder reads the History back and compares it with his,
 * entry by entry (a preset's sliders together with the preset's entry).
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Crop, Film, Group, HistoryEntry, Step } from './reddit-ad-film';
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

/** How the presets are made: slider by slider (the default), or clicked in the left column as he did. */
const PRESETS = process.env.REDDIT_AD_STATUE_PRESETS || 'sliders';
if (PRESETS !== 'sliders' && PRESETS !== 'click') throw new Error(`REDDIT_AD_STATUE_PRESETS must be sliders or click, not ${PRESETS}`);
const CLICK_PRESETS = PRESETS === 'click';

/** Clicked: the left column is open from his first preset to just after his second (the profile is chosen between). */
const PRESETS_OPEN_FROM = 4;
const PRESETS_OPEN_TO = 8;

/** The order the rail's groups come in, for a preset's sliders: Light, then Color, then Detail. */
const GROUP_ORDER: readonly Group[] = ['Light', 'Color', 'Detail'];

/** A preset's values as the sliders that set them, group by group in the rail's order; the white balance's mode is set by its sliders. */
function presetSliders(fields: Fields): { path: string; value: number; slider: ReturnType<typeof sliderOf> }[] {
  return Object.entries(fields)
    .filter(([path]) => path !== 'whiteBalance.mode')
    .map(([path, value]) => ({ path, value: value as number, slider: sliderOf(path) }))
    .sort((a, b) => GROUP_ORDER.indexOf(a.slider.group) - GROUP_ORDER.indexOf(b.slider.group));
}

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
    if (CLICK_PRESETS && entry === PRESETS_OPEN_FROM) steps.push({ kind: 'presets', open: true });
    const paths = Object.keys(fields);
    if (label.startsWith('Preset: ') && CLICK_PRESETS) {
      steps.push({ kind: 'preset', name: label.slice('Preset: '.length), entry });
    } else if (label.startsWith('Preset: ')) {
      const sliders = presetSliders(fields);
      sliders.forEach(({ value, slider }, i) => {
        toGroup(slider.group);
        steps.push({ kind: 'slide', tool: slider.tool, label: slider.label, to: value, entry, part: `${label.slice('Preset: '.length)} ${i + 1} of ${sliders.length}` });
      });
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
    if (CLICK_PRESETS && entry === PRESETS_OPEN_TO) steps.push({ kind: 'presets', open: false });
  }
  steps.push({ kind: 'rest' });
  return steps;
}

/** The History the session must leave: his, with each preset set by sliders as its sliders' steps adding up to it. */
function expectedHistory(): HistoryEntry[] {
  return EDIT.entries.map(([, label, fields]): HistoryEntry => {
    if (CLICK_PRESETS || !label.startsWith('Preset: ')) return [label, fields];
    return { replaces: label, fields, steps: presetSliders(fields).map(({ path, value, slider }) => ({ label: slider.label, path, value })) };
  });
}

export const statue: Film = {
  name: 'statue',
  photo: EDIT.photo.playgroundFileId.replace(/^playground:|:original$/g, ''),
  fileName: EDIT.photo.fileName,
  stars: JSON.parse(EDIT.editColumn['photonamous.edit-stars'] ?? '[]') as string[],
  crop: FINISHED['framing.crop'] as Crop,
  // 48 steps (57 with the presets by sliders) in a little more than the cocktail's 8 s: the curves' small
  // moves and the crop are dragged quicker than the recorder's own, so the sliders keep their share of the time.
  // The column's fold adds about 1.4 s to the ending; the edit gives up a little so the film stays in 16.5 s.
  seconds: CLICK_PRESETS ? 8.5 : 8.4,
  pace: { curve: 0.5, crop: 0.6 },
  ending: 'split',
  steps: buildSteps(),
  expected: FINISHED,
  editColumn: EDIT.editColumn,
  history: expectedHistory(),
  variant: CLICK_PRESETS ? '-presets' : '',
  // The before and after on the photo alone, most of the frame: the Edit column folded first (Seamus's idea).
  foldColumn: true,
  // On the zoom bar's empty middle, between Full and the eye: the column is full of his open tools.
  rest: { fromRight: 520, fromBottom: 18 },
  dataFiles: [DATA],
};
