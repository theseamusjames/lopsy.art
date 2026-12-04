import { CommandError } from '../command';
import { defineCommand } from '../registry';
import { requireDocument, requireEngine } from '../context';
import { refusalError } from '../refusal';
import { findFontEntry } from '../../app/local-fonts-store';
import { ASCII_FILL_MAX_GLYPHS, applyAsciiFill } from '../../app/MenuBar/ascii-fill-actions';
import {
  ASCII_FILL_MAX_CHARACTERS,
  ASCII_FILL_MAX_SEED,
  ASCII_FILL_MAX_SIZE,
  ASCII_FILL_MIN_SIZE,
  ASCII_FILL_ORDERS,
  DEFAULT_ASCII_FILL_SETTINGS,
  newAsciiFillSeed,
  type AsciiFillSettings,
} from '../../filters/ascii-fill';
import { buildFontFamilyValue, extractFamilyName } from '../../utils/font-loader';

export interface AsciiFillCommandResult {
  /** The text layer the fill added. */
  id: string;
  name: string;
  /** Characters placed, spaces not counted. */
  characters: number;
  lines: number;
  /** The seed the fill used: pass it back to draw the same random fill again. */
  seed: number;
}

function fontFamilyValue(family: string): string {
  const entry = findFontEntry(family);
  if (!entry) {
    throw new CommandError('invalid', `paint.ascii-fill: font must be a font family text.fonts lists, got ${JSON.stringify(family)}`);
  }
  return buildFontFamilyValue(entry.family, entry.category);
}

/** paint.ascii-fill's params for the dialog's settings: what its Apply invokes. */
export function asciiFillParams(settings: AsciiFillSettings): Record<string, unknown> {
  return {
    font: extractFamilyName(settings.fontFamily),
    size: settings.fontSize,
    characters: settings.characters,
    order: settings.order,
    traceEdges: settings.traceEdges,
    seed: settings.seed,
  };
}

export const paintAsciiFill = defineCommand({
  id: 'paint.ascii-fill',
  summary:
    `Fills the selection, or the whole document when there is none, with characters laid out to fit the area's shape, as Edit > Fill with ASCII...'s Apply does. The fill is a new text layer above the active layer, named "ASCII Fill N", in the foreground colour (color.set); it becomes the active layer. One history step ("ASCII Fill"). The command resolves once the font has loaded and the layer is in. Refused for an area too small for one character or needing more than ${ASCII_FILL_MAX_GLYPHS}. Returns the new layer's id and name, the characters and lines placed, and the seed.`,
  surface: 'document',
  params: {
    font: {
      type: 'string',
      default: extractFamilyName(DEFAULT_ASCII_FILL_SETTINGS.fontFamily),
      description: 'A font family name from text.fonts; the fill uses its regular weight. A monospace family keeps the characters on a grid.',
    },
    size: {
      type: 'number',
      min: ASCII_FILL_MIN_SIZE,
      max: ASCII_FILL_MAX_SIZE,
      default: DEFAULT_ASCII_FILL_SETTINGS.fontSize,
      description: 'Font size in pixels; a line is 1.2 times as tall.',
    },
    characters: {
      type: 'string',
      maxLength: ASCII_FILL_MAX_CHARACTERS,
      default: DEFAULT_ASCII_FILL_SETTINGS.characters,
      description: 'The string the fill draws its characters from; a space in it leaves a cell blank. Empty (or only spaces) means every printable ASCII character, ! to ~.',
    },
    order: {
      type: 'string',
      enum: ASCII_FILL_ORDERS,
      default: DEFAULT_ASCII_FILL_SETTINGS.order,
      description: 'random: each cell draws a character from the string at random. repeat: the string runs through the filled cells in reading order. tile: it starts over on every row and keeps counting across gaps.',
    },
    traceEdges: {
      type: 'boolean',
      default: DEFAULT_ASCII_FILL_SETTINGS.traceEdges,
      description: 'Draws the area\'s edge with | - _ " / \\ where it cuts through a character cell.',
    },
    seed: {
      type: 'number',
      integer: true,
      min: 0,
      max: ASCII_FILL_MAX_SEED,
      optional: true,
      description: 'Names one random fill: the same seed, settings and area give the same characters. Omitted means a new one, as the dialog\'s Regenerate picks.',
    },
  },
  async run({ font, size, characters, order, traceEdges, seed }): Promise<AsciiFillCommandResult> {
    requireDocument();
    requireEngine();
    const settings: AsciiFillSettings = {
      fontFamily: fontFamilyValue(font),
      fontSize: size,
      characters,
      order,
      traceEdges,
      seed: seed ?? newAsciiFillSeed(),
    };
    const outcome = await applyAsciiFill(settings);
    if (outcome.refusal) throw refusalError(outcome.refusal);
    const { layerId, layerName, characters: placed, lines } = outcome.result;
    return { id: layerId, name: layerName, characters: placed, lines, seed: settings.seed };
  },
});
