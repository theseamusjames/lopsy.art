import { useToolSettingsStore } from '../../app/tool-settings-store';
import { useUIStore } from '../../app/ui-store';
import { useEditorStore } from '../../app/editor-store';
import { getEngine } from '../../engine-wasm/engine-state';
import {
  rerenderCommittedTextLayerAnchored,
  placeTextLayerAtAnchor,
  refreshCommittedTextLayerFont,
  invalidateEditingTextCache,
  invalidatePathTextCache,
  resetTextLayerLayout,
  alignChangeAnchorShift,
} from '../../engine-wasm/engine-sync';
import { getGlyphPositions } from '../../engine-wasm/wasm-bridge';
import { alignmentAnchorShift, blockWidthFromGlyphs, isPointTextLayout } from './point-text-align';
import { findFontEntry, loadLocalFontToEngine } from '../../app/local-fonts-store';
import { extractFamilyName, loadGoogleFont, loadFontBinaryToEngine } from '../../utils/font-loader';
import { coalesceToAnimationFrame } from '../../utils/raf-coalesce';
import { clearJsPixelData } from '../../app/store/clear-js-pixel-data';
import { pathTextThrottle } from '../../engine-wasm/path-text-throttle';
import type { TextSettings } from './text-settings';
import type { TextAlign, TextLayer } from '../../types';
import { placementProps } from './text-transform';

/** TextSettings keys that map onto a TextLayer property, and how. */
const SETTING_TO_LAYER = {
  fontSize: 'fontSize',
  fontFamily: 'fontFamily',
  fontWeight: 'fontWeight',
  fontStyle: 'fontStyle',
  align: 'textAlign',
  underline: 'underline',
  strikethrough: 'strikethrough',
  lineHeight: 'lineHeight',
  letterSpacing: 'letterSpacing',
  paragraphSpacing: 'paragraphSpacing',
  vertical: 'vertical',
} as const satisfies Partial<Record<keyof TextSettings, keyof TextLayer>>;

interface Anchored {
  x: number;
  y: number;
  anchorX: number;
  anchorY: number;
}

/**
 * Anchor cached at the start of a slider drag (#758). While set, subsequent
 * `applyTextSetting` calls place the new texture at this anchor directly
 * instead of paying to re-rasterize the *old* layer just to recover its
 * offset. The anchor is a property of the layout origin and cannot change
 * mid-drag, so caching it is safe.
 */
let dragAnchor: { layerId: string; anchorX: number; anchorY: number } | null = null;

/** The committed text layer that panel/options edits should target, or null. */
function selectedCommittedTextLayer(): TextLayer | null {
  // While editing, the live sync owns the preview — don't touch a committed layer.
  if (useUIStore.getState().textEditing) return null;
  const editor = useEditorStore.getState();
  const id = editor.document.activeLayerId;
  const layer = editor.document.layers.find((l): l is TextLayer => l.id === id && l.type === 'text');
  return layer ?? null;
}

/**
 * Push one history entry before mutating the selected committed text layer
 * and return that layer (null while editing — commit handles history there).
 * Clears any cached drag anchor: this starts a new, non-drag edit.
 */
export function pushTextLayerHistory(): TextLayer | null {
  dragAnchor = null;
  const layer = selectedCommittedTextLayer();
  if (!layer) return null;
  useEditorStore.getState().pushHistory('Text');
  return layer;
}

/**
 * Start a slider drag: push one history entry so the pre-change texture is
 * snapshotted, and cache the layer's current anchor so the drag's
 * `applyTextSetting` stream can skip the "measure the old layer to find its
 * offset" rasterization on every pointer-move (#758). Must be paired with
 * {@link endTextLayerHistory}; one-shot changes use
 * {@link applyDiscreteTextSetting} instead.
 */
export function beginTextLayerHistory(): void {
  // Path text re-renders on the CPU: a drag re-renders it at the pace its cost allows, not on every move (#2064).
  pathTextThrottle.begin();
  const layer = pushTextLayerHistory();
  if (!layer) return;

  const engine = getEngine();
  if (!engine || layer.pathId) return;

  // The current layer's texture is placed at `anchor + oldRenderOffset`, so
  // recovering the anchor requires knowing `oldRenderOffset`. This one
  // rasterization is the price we pay once at drag start; subsequent
  // `applyTextSetting` calls during the drag reuse the cached anchor.
  const result = rerenderCommittedTextLayerAnchored(engine, layer, layer);
  if (result) {
    dragAnchor = { layerId: layer.id, anchorX: result.anchorX, anchorY: result.anchorY };
  }
}

/**
 * End a slider drag (or any grouped edit sequence): flush the coalesced
 * re-render so the final value is applied even if rAF hasn't fired since
 * the last event, then drop the cached anchor.
 */
export function endTextLayerHistory(): void {
  rerenderCoalesced.flush();
  if (dragAnchor) clearJsPixelData(dragAnchor.layerId);
  dragAnchor = null;
  if (!pathTextThrottle.isInBurst) return;
  pathTextThrottle.end();
  // A path-text render the burst held back is drawn on the next frame, with the final value.
  useEditorStore.getState().notifyRender();
}

/**
 * Apply a one-shot setting change (a select or toggle) as its own history
 * entry. Unlike a slider drag it takes the synchronous re-render path, so a
 * Style change also loads the face it needs (#1152). Resolves once that face
 * has loaded and the text was re-rendered with it.
 */
export function applyDiscreteTextSetting<K extends keyof TextSettings>(key: K, value: TextSettings[K]): Promise<void> {
  pushTextLayerHistory();
  return applyTextSetting(key, value);
}

/**
 * Re-render a committed text layer's GPU texture after a property change,
 * keeping the text anchored (the new texture is placed so the type origin
 * stays put). Returns the anchor so callers can re-place the layer later
 * (e.g. once an async web-font download completes).
 */
function rerenderLayer(oldLayer: TextLayer, newLayer: TextLayer): Anchored | null {
  const editor = useEditorStore.getState();
  if (newLayer.pathId) {
    invalidatePathTextCache(newLayer.id);
    return null;
  }
  const engine = getEngine();
  if (!engine) return null;
  markTextTextureWritten(newLayer.id);

  // Fast path during a drag: the anchor was recovered once at drag start,
  // so we can place the new texture without another old-layer rasterization.
  if (dragAnchor && dragAnchor.layerId === newLayer.id) {
    const pos = placeTextLayerAtAnchor(engine, newLayer, dragAnchor.anchorX, dragAnchor.anchorY);
    if (pos) {
      editor.updateTextLayerProperties(newLayer.id, placementProps(pos));
      return { x: pos.x, y: pos.y, anchorX: dragAnchor.anchorX, anchorY: dragAnchor.anchorY };
    }
    return null;
  }

  const result = rerenderCommittedTextLayerAnchored(engine, oldLayer, newLayer);
  if (result) editor.updateTextLayerProperties(newLayer.id, placementProps(result));
  return result;
}

/**
 * The re-render writes the layer's GPU texture behind history's back. Unless
 * the layer is marked dirty, the snapshot undo takes of the live state
 * reuses the pre-change handle whenever x/y didn't move, so redo restores
 * the old glyphs (#1370). Mid-drag the thumbnail bump is skipped (one
 * readback per frame); `endTextLayerHistory` bumps once at the end.
 */
function markTextTextureWritten(layerId: string): void {
  const isDragging = dragAnchor !== null && dragAnchor.layerId === layerId;
  clearJsPixelData(layerId, { shouldBumpVersion: !isDragging });
}

/**
 * Coalesce re-renders during high-frequency slider drags. Every
 * `applyTextSetting` call updates the store synchronously (so downstream
 * subscribers see the latest value immediately) but the GPU-side re-render
 * happens at most once per animation frame with the latest layer state.
 */
const rerenderCoalesced = coalesceToAnimationFrame((layerId: string) => {
  const editor = useEditorStore.getState();
  const layer = editor.document.layers.find((l): l is TextLayer => l.id === layerId && l.type === 'text');
  if (!layer) return;
  // We no longer have the true "old" layer here — during a coalesced drag
  // the cached anchor is what makes this work; the anchor-cache branch of
  // rerenderLayer doesn't consult `oldLayer`, so passing the current layer
  // twice is correct. Outside a drag, `rerenderCoalesced.flush()` is not
  // called, and callers that need synchronous, anchored re-render (like
  // font family/weight changes) still take the direct path.
  rerenderLayer(layer, layer);
});

/**
 * Refresh text after a web-font binary finishes downloading: re-render the
 * live-editing preview, the committed target layer that was changed, and
 * every other committed text layer that uses the same family, so glyphs
 * switch from the Inter fallback to the real font (staying anchored).
 */
function refreshTextAfterFontLoad(
  target: { id: string; anchorX: number; anchorY: number } | null,
  family?: string,
): void {
  const engine = getEngine();
  if (!engine) return;
  const editor = useEditorStore.getState();
  const editing = useUIStore.getState().textEditing;

  if (editing) {
    // The engine dedups layout by props hash; the props are unchanged (only the
    // font's availability changed), so drop the cached layout to force a re-shape
    // with the now-loaded font on the next syncTextLayers.
    resetTextLayerLayout(engine, editing.layerId);
    invalidateEditingTextCache(engine);
    editor.notifyRender();
    return;
  }

  const familyName = family ? extractFamilyName(family) : null;

  if (target) {
    const layer = editor.document.layers.find(
      (l): l is TextLayer => l.id === target.id && l.type === 'text',
    );
    if (layer && !layer.pathId) {
      // Force a re-shape (see above), then re-render anchored with the real font.
      resetTextLayerLayout(engine, layer.id);
      const pos = placeTextLayerAtAnchor(engine, layer, target.anchorX, target.anchorY);
      if (pos) editor.updateTextLayerProperties(layer.id, placementProps(pos));
      markTextTextureWritten(layer.id);
    }
  }

  // #836 — refresh any other committed text layer that shares the family
  // that just finished loading. A layer typed and committed while the
  // binary was still downloading is neither `editing` nor `target`, so
  // without this it would stay in the Inter fallback forever.
  if (familyName) {
    for (const l of editor.document.layers) {
      if (l.type !== 'text') continue;
      if (target && l.id === target.id) continue;
      if (extractFamilyName((l as TextLayer).fontFamily) !== familyName) continue;
      if ((l as TextLayer).pathId) {
        invalidatePathTextCache(l.id);
        continue;
      }
      // Not the target layer that owns a tracked anchor — recover this
      // layer's anchor from its own still-cached (fallback-shaped) layout
      // rather than treating `l.x`/`l.y` as the anchor directly, which would
      // double-count the alignment render offset for centered/right-aligned
      // area text (#888).
      const pos = refreshCommittedTextLayerFont(engine, l as TextLayer);
      if (pos) editor.updateTextLayerProperties(l.id, placementProps(pos));
      markTextTextureWritten(l.id);
    }
  }

  editor.notifyRender();
}

/**
 * Set a text tool setting and, when a committed text layer is selected (and not
 * editing), apply the change to that layer immediately (Character-panel style).
 * Does NOT push history — use {@link applyDiscreteTextSetting} for a one-shot
 * change, or bracket a drag with {@link beginTextLayerHistory} /
 * {@link endTextLayerHistory}.
 *
 * During a slider drag (between `beginTextLayerHistory` and
 * `endTextLayerHistory`) the GPU re-render is coalesced to one per animation
 * frame; the store still updates synchronously so React reflects the value
 * without lag.
 *
 * Resolves once a face a Style change needed has loaded and been rendered
 * with (at once for every other setting).
 */
export function applyTextSetting<K extends keyof TextSettings>(key: K, value: TextSettings[K]): Promise<void> {
  const previousAlign = useToolSettingsStore.getState().settings.text.align;
  useToolSettingsStore.getState().setTextSetting(key, value);

  const layerKey = (SETTING_TO_LAYER as Record<string, keyof TextLayer | undefined>)[key];
  if (!layerKey) return Promise.resolve();
  const layer = selectedCommittedTextLayer();
  if (!layer) {
    const loading = key === 'fontStyle' ? refreshWhenStyleLoads(null) : Promise.resolve();
    if (key === 'align') keepEditedBlockInPlace(previousAlign, value as TextAlign);
    return loading;
  }

  const clamped = useToolSettingsStore.getState().settings.text[key];
  if (key === 'align' && dragAnchor && dragAnchor.layerId === layer.id) {
    const engine = getEngine();
    if (engine) dragAnchor.anchorX += alignChangeAnchorShift(engine, layer, clamped as TextAlign);
  }
  useEditorStore.getState().updateTextLayerProperties(layer.id, { [layerKey]: clamped });

  if (dragAnchor && dragAnchor.layerId === layer.id) {
    // In-drag path: coalesce the GPU render to the next animation frame so a
    // 250 Hz pen tablet stops rasterizing multiple times per displayed frame.
    rerenderCoalesced(layer.id);
    if (key === 'fontStyle') {
      return refreshWhenStyleLoads({ id: layer.id, anchorX: dragAnchor.anchorX, anchorY: dragAnchor.anchorY });
    }
    return Promise.resolve();
  }

  const anchor = rerenderLayer(layer, { ...layer, [layerKey]: clamped } as TextLayer);
  if (key === 'fontStyle') {
    return refreshWhenStyleLoads(anchor ? { id: layer.id, anchorX: anchor.anchorX, anchorY: anchor.anchorY } : null);
  }
  return Promise.resolve();
}

/**
 * Point text is aligned about its anchor, so moving the anchor across the
 * block keeps the text being edited in place while its lines realign (the
 * committed-layer equivalent is `alignChangeAnchorShift`). Text still being
 * typed after the click that made it keeps its anchor on that click point
 * instead: the click says where the text goes, as when Align is picked
 * before clicking.
 */
function keepEditedBlockInPlace(from: TextAlign, to: TextAlign): void {
  const ui = useUIStore.getState();
  const editing = ui.textEditing;
  const engine = getEngine();
  if (!editing || !engine || from === to || editing.text.length === 0) return;
  if (editing.isNew) return;
  if (!isPointTextLayout(editing.bounds.width, useToolSettingsStore.getState().settings.text.vertical)) return;
  const layer = useEditorStore.getState().document.layers.find((l) => l.id === editing.layerId);
  if (layer?.type === 'text' && layer.pathId) return;

  const width = blockWidthFromGlyphs(getGlyphPositions(engine, editing.layerId));
  const shift = alignmentAnchorShift(from, to, width);
  if (shift === 0) return;
  ui.updateTextEditingBounds({ ...editing.bounds, x: editing.bounds.x + shift });
  ui.updateTextEditingSelection(editing.text, editing.cursorPos, editing.selectionAnchor);
}

/**
 * A Style change needs the family's face for that style in the engine —
 * Google families only ship the upright binary until italic is asked for
 * (#951). Load it and re-render once it lands.
 */
function refreshWhenStyleLoads(target: { id: string; anchorX: number; anchorY: number } | null): Promise<void> {
  const text = useToolSettingsStore.getState().settings.text;
  const { loading } = ensureWeightLoaded(text.fontFamily, text.fontWeight);
  return loading.then((loaded) => {
    if (loaded) refreshTextAfterFontLoad(target, text.fontFamily);
  });
}

/**
 * Snap `weight` to the nearest weight the font offers, and load its binary
 * for the current Style setting.
 */
function ensureWeightLoaded(family: string, weight: number): { weight: number; loading: Promise<boolean> } {
  const name = extractFamilyName(family);
  const entry = findFontEntry(name);
  if (!entry) return { weight, loading: Promise.resolve(false) };

  const resolved = entry.weights.includes(weight)
    ? weight
    : entry.weights.reduce((prev, curr) => (Math.abs(curr - weight) < Math.abs(prev - weight) ? curr : prev));

  if (entry.source === 'google') {
    // A failed stylesheet is dropped from the loader's cache, so picking the
    // family again retries; nothing to do with the rejection here.
    loadGoogleFont(name, entry.weights, entry.hasItalic).catch(() => undefined);
    const isItalic = entry.hasItalic && useToolSettingsStore.getState().settings.text.fontStyle === 'italic';
    return { weight: resolved, loading: loadFontBinaryToEngine(name, resolved, isItalic) };
  }
  if (entry.source === 'local') return { weight: resolved, loading: loadLocalFontToEngine(name) };
  return { weight: resolved, loading: Promise.resolve(false) };
}

/**
 * Apply a font family: record it as recent, load the CSS/engine font, snap the
 * weight to an available one, apply to a selected committed layer, and re-render
 * once the (possibly freshly downloaded) binary is available so the text doesn't
 * linger on the Inter fallback. Resolves after that re-render (or once the
 * load failed).
 */
export function applyTextFontFamily(family: string): Promise<void> {
  const ts = useToolSettingsStore.getState();
  ts.setTextSetting('fontFamily', family);
  const name = extractFamilyName(family);
  ts.addRecentFont(name);

  const { weight, loading } = ensureWeightLoaded(family, ts.settings.text.fontWeight);
  ts.setTextSetting('fontWeight', weight);

  const layer = pushTextLayerHistory();
  let anchor: Anchored | null = null;
  if (layer) {
    useEditorStore.getState().updateTextLayerProperties(layer.id, { fontFamily: family, fontWeight: weight });
    anchor = rerenderLayer(layer, { ...layer, fontFamily: family, fontWeight: weight } as TextLayer);
  }

  const targetId = layer?.id;
  return loading.then((loaded) => {
    if (!loaded) return;
    refreshTextAfterFontLoad(
      targetId && anchor ? { id: targetId, anchorX: anchor.anchorX, anchorY: anchor.anchorY } : null,
      family,
    );
  });
}

/**
 * Apply a font weight, loading the weight's binary and re-rendering once it's
 * available (same anchored async-refresh as {@link applyTextFontFamily}).
 * Pushes its own history entry for committed layers.
 */
export function applyTextWeight(weight: number): Promise<void> {
  const ts = useToolSettingsStore.getState();
  const family = ts.settings.text.fontFamily;
  const { weight: resolved, loading } = ensureWeightLoaded(family, weight);
  ts.setTextSetting('fontWeight', resolved);

  const layer = pushTextLayerHistory();
  let anchor: Anchored | null = null;
  if (layer) {
    useEditorStore.getState().updateTextLayerProperties(layer.id, { fontWeight: resolved });
    anchor = rerenderLayer(layer, { ...layer, fontWeight: resolved } as TextLayer);
  }

  const targetId = layer?.id;
  return loading.then((loaded) => {
    if (!loaded) return;
    refreshTextAfterFontLoad(
      targetId && anchor ? { id: targetId, anchorX: anchor.anchorX, anchorY: anchor.anchorY } : null,
      family,
    );
  });
}

/**
 * Apply a property patch that has no tool-setting counterpart (e.g. text
 * colour, #1154) to the selected committed text layer and re-render it,
 * coalesced while a grouped edit is open. Does NOT push history — call
 * {@link beginTextLayerHistory} first. Returns false when no committed text
 * layer is selected (or one is being edited).
 */
export function applyCommittedTextLayerPatch(patch: Partial<TextLayer>): boolean {
  const layer = selectedCommittedTextLayer();
  if (!layer) return false;
  useEditorStore.getState().updateTextLayerProperties(layer.id, patch);
  if (dragAnchor && dragAnchor.layerId === layer.id) {
    rerenderCoalesced(layer.id);
    return true;
  }
  rerenderLayer(layer, { ...layer, ...patch } as TextLayer);
  return true;
}
