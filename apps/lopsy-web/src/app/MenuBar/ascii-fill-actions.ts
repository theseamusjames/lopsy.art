import { useEditorStore } from '../editor-store';
import { useToolSettingsStore } from '../tool-settings-store';
import { toDocumentColor } from '../document-color';
import { findFontEntry, loadLocalFontToEngine } from '../local-fonts-store';
import { setLivePreviewShowing } from '../live-preview';
import { getEngine } from '../../engine-wasm/engine-state';
import { flushLayerSync, placeTextLayerAtAnchor } from '../../engine-wasm/engine-sync';
import {
  getGlyphPositions,
  isFontLoaded,
  removeTextLayerState,
  setTextLayerContent,
  type Engine,
} from '../../engine-wasm/wasm-bridge';
import type { Refusal } from '../../commands/refusal';
import { createTextLayer } from '../../layers/layer-model';
import { nextDefaultLayerName } from '../../layers/layer-naming';
import { extractFamilyName, loadFontBinaryToEngine, loadGoogleFont } from '../../utils/font-loader';
import type { Color, TextLayer } from '../../types';
import {
  DEFAULT_ASCII_FILL_SETTINGS,
  charactersToMeasure,
  layoutAsciiFill,
  metricsFromProbe,
  regionBounds,
  type AsciiFillChoices,
  type AsciiFillLayout,
  type AsciiFillMetrics,
  type AsciiFillRegion,
  type AsciiFillSettings,
} from '../../filters/ascii-fill';

/** Line pitch as a multiple of the font size: tight enough that rows read as one texture. */
export const ASCII_FILL_LINE_HEIGHT = 1.2;
/** The most characters one fill may place; the text engine lays the layer out again on every edit. */
export const ASCII_FILL_MAX_GLYPHS = 20_000;

const PROBE_LAYER_ID = '__ascii-fill-probe';
const REGULAR = 400;

export interface AsciiFillResult {
  /** The text layer the fill added. */
  readonly layerId: string;
  readonly layerName: string;
  /** Characters placed, spaces not counted. */
  readonly characters: number;
  readonly lines: number;
}

/** What a fill came to: the layer it made, or why it made none. */
export type AsciiFillOutcome =
  | { readonly result: AsciiFillResult; readonly refusal?: undefined }
  | { readonly result?: undefined; readonly refusal: Refusal };

const NO_ENGINE: Refusal = { reason: 'The editor has no graphics engine running.', notice: null };
const CHANGED: Refusal = { reason: 'The document changed before the fill landed, so nothing was filled.', notice: null };
const NOTHING_THERE: Refusal = { reason: 'The selection is empty, so there is no area to fill.', notice: 'info' };
const TOO_SMALL: Refusal = {
  reason: 'That area is too small for a character at this size: lower Size.',
  notice: 'info',
};
const TOO_MANY: Refusal = {
  reason: `That area needs more than ${ASCII_FILL_MAX_GLYPHS.toLocaleString('en-US')} characters at this size: raise Size or fill a smaller area.`,
  notice: 'info',
};
const NO_METRICS: Refusal = { reason: 'The font could not be measured, so nothing was filled.', notice: 'error' };

let remembered: AsciiFillChoices = DEFAULT_ASCII_FILL_SETTINGS;

/** The settings of the last fill applied in this session, for the dialog to open with. */
export function rememberedAsciiFillSettings(): AsciiFillChoices {
  return remembered;
}

interface FontRequest {
  readonly weight: number;
  /** Whether the engine can already draw the family, or never will: nothing to wait for. */
  readonly isReady: boolean;
  /** Settles once the engine has the face, or cannot get it and will draw its fallback. */
  readonly loading: Promise<unknown>;
}

/**
 * Starts loading the family's regular face into the engine. A family the
 * engine cannot get is drawn in its fallback face, which the layout then
 * measures, so the fill still fits.
 */
function requestFont(engine: Engine, fontFamily: string): FontRequest {
  const name = extractFamilyName(fontFamily);
  const entry = findFontEntry(name);
  if (!entry) return { weight: REGULAR, isReady: true, loading: Promise.resolve() };
  const weight = entry.weights.reduce((best, w) => (Math.abs(w - REGULAR) < Math.abs(best - REGULAR) ? w : best));
  const isReady = isFontLoaded(engine, name);
  if (entry.source === 'local') return { weight, isReady, loading: loadLocalFontToEngine(name) };
  if (entry.source === 'google') loadGoogleFont(name, entry.weights, entry.hasItalic).catch(() => undefined);
  return { weight, isReady, loading: loadFontBinaryToEngine(name, weight) };
}

/** Starts loading a family the dialog just picked, so the preview or Apply does not wait for it. */
export function prepareAsciiFillFont(fontFamily: string): void {
  const engine = getEngine();
  if (engine) requestFont(engine, fontFamily).loading.catch(() => undefined);
}

function textProps(text: string, settings: AsciiFillSettings, weight: number, color: Color): string {
  return JSON.stringify({
    text,
    fontFamily: settings.fontFamily,
    fontSize: settings.fontSize,
    fontWeight: weight,
    fontStyle: 'normal',
    color: [color.r / 255, color.g / 255, color.b / 255, color.a],
    colorSpans: [],
    lineHeight: ASCII_FILL_LINE_HEIGHT,
    letterSpacing: 0,
    paragraphSpacing: 0,
    textAlign: 'left',
    areaWidth: null,
    underline: false,
    strikethrough: false,
    vertical: false,
  });
}

function measureFont(engine: Engine, settings: AsciiFillSettings, weight: number, color: Color): AsciiFillMetrics | null {
  const characters = [' ', ...charactersToMeasure(settings.characters, settings.traceEdges)];
  const probe = characters.map((ch) => `|${ch}|`).join('\n');
  setTextLayerContent(engine, PROBE_LAYER_ID, textProps(probe, settings, weight, color));
  const positions = getGlyphPositions(engine, PROBE_LAYER_ID);
  removeTextLayerState(engine, PROBE_LAYER_ID);
  return metricsFromProbe(positions, characters);
}

/** The area a fill covers: the selection when there is one, otherwise the whole document. */
function fillRegion(): AsciiFillRegion {
  const { document, selection } = useEditorStore.getState();
  const mask = selection.active && selection.mask ? selection.mask : null;
  return { mask, width: document.width, height: document.height };
}

type Plan = { readonly layout: AsciiFillLayout; readonly refusal?: undefined } | { readonly layout?: undefined; readonly refusal: Refusal };

function planFill(engine: Engine, settings: AsciiFillSettings, weight: number, color: Color): Plan {
  const region = fillRegion();
  const bounds = regionBounds(region);
  if (!bounds) return { refusal: NOTHING_THERE };
  const metrics = measureFont(engine, settings, weight, color);
  if (!metrics) return { refusal: NO_METRICS };
  const layout = layoutAsciiFill(region, bounds, metrics, {
    characters: settings.characters,
    order: settings.order,
    traceEdges: settings.traceEdges,
    seed: settings.seed,
    limit: ASCII_FILL_MAX_GLYPHS,
  });
  if (!layout || layout.glyphCount === 0) return { refusal: TOO_SMALL };
  if (layout.isOverLimit) return { refusal: TOO_MANY };
  return { layout };
}

/** Adds the fill's text layer above the active one and draws it; no history step of its own. */
function addFillLayer(
  engine: Engine,
  layout: AsciiFillLayout,
  settings: AsciiFillSettings,
  weight: number,
  color: Color,
): AsciiFillResult {
  const editor = useEditorStore.getState();
  const layer: TextLayer = {
    ...createTextLayer({
      name: nextDefaultLayerName(editor.document.layers, 'ASCII Fill'),
      text: layout.lines.join('\n'),
      fontFamily: settings.fontFamily,
      fontSize: settings.fontSize,
      color,
    }),
    fontWeight: weight,
    lineHeight: ASCII_FILL_LINE_HEIGHT,
    x: layout.x,
    y: layout.y,
  };
  editor.addTextLayer(layer, { recordHistory: false });
  flushLayerSync(useEditorStore.getState());
  const placed = placeTextLayerAtAnchor(engine, layer, layout.x, layout.y);
  if (placed) editor.updateTextLayerProperties(layer.id, { x: placed.x, y: placed.y });
  useEditorStore.getState().notifyRender();
  return { layerId: layer.id, layerName: layer.name, characters: layout.glyphCount, lines: layout.lines.length };
}

function fillNow(engine: Engine, settings: AsciiFillSettings, weight: number): AsciiFillOutcome {
  const tools = useToolSettingsStore.getState();
  const color = toDocumentColor(tools.foregroundColor);
  const plan = planFill(engine, settings, weight, color);
  if (plan.refusal) return { refusal: plan.refusal };
  useEditorStore.getState().pushHistory('ASCII Fill');
  const result = addFillLayer(engine, plan.layout, settings, weight, color);
  tools.addRecentColor(color);
  tools.addRecentFont(extractFamilyName(settings.fontFamily));
  remembered = {
    characters: settings.characters,
    fontFamily: settings.fontFamily,
    fontSize: settings.fontSize,
    order: settings.order,
    traceEdges: settings.traceEdges,
  };
  return { result };
}

/**
 * Edit > Fill with ASCII...'s Apply: fills the selection, or the whole
 * document without one, with characters laid out to fit its shape, as a new
 * text layer above the active layer in the foreground colour. One history
 * step, "ASCII Fill". The fill is made at once when the engine has the
 * font, and once it has arrived otherwise.
 */
export function applyAsciiFill(settings: AsciiFillSettings): Promise<AsciiFillOutcome> {
  const engine = getEngine();
  if (!engine) return Promise.resolve({ refusal: NO_ENGINE });
  const font = requestFont(engine, settings.fontFamily);
  if (font.isReady) return Promise.resolve(fillNow(engine, settings, font.weight));
  const documentId = useEditorStore.getState().document.id;
  return font.loading.catch(() => undefined).then(() => {
    const isSameDocument = getEngine() === engine && useEditorStore.getState().document.id === documentId;
    return isSameDocument ? fillNow(engine, settings, font.weight) : { refusal: CHANGED };
  });
}

interface Preview {
  /** The layer showing the preview, while there is one. */
  layerId: string | null;
  /** The layer that was active when the preview began, made active again when its layer goes. */
  readonly activeLayerId: string | null;
  /** Counts the preview requests, so a slow one cannot overwrite a later one. */
  request: number;
}

let preview: Preview | null = null;

function removePreviewLayer(current: Preview): void {
  if (!current.layerId) return;
  const editor = useEditorStore.getState();
  editor.removeLayer(current.layerId, { recordHistory: false });
  current.layerId = null;
  const { activeLayerId, layers } = useEditorStore.getState().document;
  const previous = current.activeLayerId;
  if (previous && previous !== activeLayerId && layers.some((l) => l.id === previous)) editor.setActiveLayer(previous);
  useEditorStore.getState().notifyRender();
}

/** The dialog's Preview was checked: later {@link previewAsciiFill} calls show the fill on the canvas. */
export function beginAsciiFillPreview(): void {
  preview = { layerId: null, activeLayerId: useEditorStore.getState().document.activeLayerId, request: 0 };
  setLivePreviewShowing(true);
}

/**
 * Shows the fill these settings would make, as a layer that is in no history
 * step and goes when the preview ends. Resolves with why there is nothing to
 * show (the area is too small, or needs too many characters), or null.
 */
export function previewAsciiFill(settings: AsciiFillSettings): Promise<string | null> {
  const current = preview;
  const engine = getEngine();
  if (!current || !engine) return Promise.resolve(null);
  const request = ++current.request;
  const font = requestFont(engine, settings.fontFamily);
  const show = (): string | null => {
    if (preview !== current || current.request !== request || getEngine() !== engine) return null;
    removePreviewLayer(current);
    const color = toDocumentColor(useToolSettingsStore.getState().foregroundColor);
    const plan = planFill(engine, settings, font.weight, color);
    if (plan.refusal) return plan.refusal.reason;
    current.layerId = addFillLayer(engine, plan.layout, settings, font.weight, color).layerId;
    return null;
  };
  if (font.isReady) return Promise.resolve(show());
  return font.loading.catch(() => undefined).then(show);
}

/** Ends the preview and takes its layer away: Preview unchecked, Cancel, or Apply about to make the real fill. */
export function cancelAsciiFillPreview(): void {
  setLivePreviewShowing(false);
  const current = preview;
  preview = null;
  if (current) removePreviewLayer(current);
}
