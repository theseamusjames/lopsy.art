import type { InteractionContext, InteractionState } from '../../app/interactions/interaction-types';
import { DEFAULT_TRANSFORM_FIELDS } from '../../app/interactions/interaction-types';
import type { Layer, Point, TextLayer } from '../../types';
import { useUIStore, type TextEditingState } from '../../app/ui-store';
import { useEditorStore } from '../../app/editor-store';
import { useToolSettingsStore } from '../../app/tool-settings-store';
import { toDocumentColor } from '../../app/document-color';
import { hitTestTextLayer } from './text-hit-test';
import { getPathTextGlyphBoxes, getPathTextLayout } from './path-text-hit-boxes';
import { pathTextOffsetAt } from './path-text-caret';
import { engineRenderedSize } from './text-geometry';
import { createTextLayer } from '../../layers/layer-model';
import { nextDefaultLayerName } from '../../layers/layer-naming';
import { clearJsPixelData } from '../../app/store/clear-js-pixel-data';
import { loadTextSettingsFromLayer } from '../../app/text-settings-layer-sync';
import { getEngine } from '../../engine-wasm/engine-state';
import {
  setTextLayerContent,
  renderTextLayer,
  renderTextLayerToTexture,
  textHitPosition,
  textLayoutBounds,
  getLayerTextureDimensions,
} from '../../engine-wasm/wasm-bridge';
import { measureTextFrame, renderTextTransformedToTexture } from '../../engine-wasm/engine-sync';
import {
  docToLayout,
  frameContains,
  matrixOf,
  textAnchorOf,
  textTransformFor,
  type TextMatrix,
} from './text-transform';
import { utf8ToUtf16 } from '../../engine-wasm/text-offset';
import {
  captureLayerGpu,
  restoreLayerGpu,
  releaseLayerGpu,
  type LayerHistoryBefore,
} from '../../app/store/layer-gpu-capture';
import { wordAt } from './text-input';
import { colorSpansProp, normalizeColorSpans } from './text-color-spans';
import { extractFamilyName } from '../../utils/font-loader';
import {
  deferHistoryEntry, discardDeferredHistoryEntry, isDeferredHistoryEntryFor,
} from '../../app/store/deferred-history';

const TEXT_DRAG_THRESHOLD = 4;

/**
 * Transient state for a click-drag text selection inside the layer being
 * edited. `anchorPos` is the fixed end (UTF-16 index) the drag extends from.
 */
const dragSelectState = {
  active: false,
  anchorPos: 0,
  layerId: '',
};

/**
 * True when the current pointer gesture started as a click *inside* the edited
 * text (caret placement, shift-click, or double-click). It tells handleTextUp
 * not to create a new text layer when the gesture ends.
 */
let editingGesture = false;

const DOUBLE_CLICK_MS = 350;
const DOUBLE_CLICK_DIST = 4;

/**
 * Last caret-click, for detecting double-clicks. The canvas dispatches pointer
 * events, whose `detail` is 0 (not the click count), so we time consecutive
 * clicks ourselves.
 */
const lastClick = { time: 0, x: 0, y: 0, layerId: '' };

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/**
 * The edited layer as it was when the editing session began. The live preview
 * renders every keystroke straight into the layer's GPU texture, so this copy
 * is the only record of the pre-edit pixels: commit pushes it as the history
 * entry's "before" state and cancel restores it (#813).
 */
let preEdit: LayerHistoryBefore | null = null;

function beginEditSession(state: TextEditingState, layer: TextLayer): void {
  discardPreEdit();
  preEdit = { layer, gpuHandle: captureLayerGpu(layer.id) };
  useUIStore.getState().startTextEditing(state);
}

function takePreEdit(layerId: string): LayerHistoryBefore | null {
  const taken = preEdit;
  preEdit = null;
  if (taken && taken.layer.id !== layerId) {
    releaseLayerGpu(taken.gpuHandle);
    return null;
  }
  return taken;
}

function discardPreEdit(): void {
  if (preEdit) releaseLayerGpu(preEdit.gpuHandle);
  preEdit = null;
}

/** Put the edited layer's texture and descriptor back to their pre-edit state. */
function restorePreEdit(layerId: string): void {
  const before = takePreEdit(layerId);
  if (!before) return;
  restoreLayerGpu(layerId, before.gpuHandle);
  releaseLayerGpu(before.gpuHandle);
  if (before.layer.type === 'text') {
    useEditorStore.getState().updateTextLayerProperties(layerId, before.layer);
  }
}

/**
 * Abandon the current editing session: a new layer is removed, an existing one
 * gets its pre-edit glyphs and position back.
 */
export function cancelTextEditing(): void {
  const uiState = useUIStore.getState();
  const editing = uiState.textEditing;
  if (!editing) return;
  uiState.cancelTextEditing();
  if (editing.isNew) {
    discardNewTextLayer(editing.layerId);
  } else {
    restorePreEdit(editing.layerId);
  }
  useEditorStore.getState().notifyRender();
}

/**
 * Remove a text layer whose session ended with no text. Its "Add Text Layer"
 * row was deferred and is dropped with it, so the session leaves no history
 * and the redo stack survives (#1783).
 */
function discardNewTextLayer(layerId: string): void {
  discardPreEdit();
  const editorState = useEditorStore.getState();
  if (discardDeferredHistoryEntry(layerId)) {
    editorState.removeLayer(layerId, { recordHistory: false });
    return;
  }
  // The row was already recorded (an undo/redo or another history change
  // happened mid-session), so the removal needs its own row.
  editorState.removeLayer(layerId);
}

/** Reset transient click/drag state. For test isolation only. */
export function resetTextInteractionState(): void {
  dragSelectState.active = false;
  dragSelectState.anchorPos = 0;
  dragSelectState.layerId = '';
  editingGesture = false;
  lastClick.time = 0;
  lastClick.x = 0;
  lastClick.y = 0;
  lastClick.layerId = '';
  preEdit = null;
}

/** Map a document point into the edited text's layout space. */
function editingLayoutPoint(editing: TextEditingState, canvasPos: Point): Point {
  const anchor = { x: editing.bounds.x, y: editing.bounds.y };
  if (editing.matrix) {
    const local = docToLayout({ anchor, matrix: editing.matrix }, canvasPos);
    if (local) return local;
  }
  return { x: canvasPos.x - anchor.x, y: canvasPos.y - anchor.y };
}

/** Map a document-space point to a UTF-16 offset in the edited text via the engine. */
function hitTestOffset(editing: TextEditingState, canvasPos: Point): number {
  // Path-bound text: the nearest placed character on the path, not the
  // engine's straight-line layout, so the click lands where the caret shows.
  // Before its first path render it has no layout, and the caret goes to the end.
  const layer = useEditorStore.getState().document.layers.find((l) => l.id === editing.layerId);
  if (layer?.type === 'text' && layer.pathId) {
    const pathLayout = getPathTextLayout(layer.id);
    const offset = pathLayout
      ? pathTextOffsetAt(pathLayout, { x: canvasPos.x - layer.x, y: canvasPos.y - layer.y })
      : null;
    return offset === null ? editing.text.length : Math.min(offset, editing.text.length);
  }
  const engine = getEngine();
  if (!engine) return editing.text.length;
  const local = editingLayoutPoint(editing, canvasPos);
  const byte = textHitPosition(engine, editing.layerId, local.x, local.y);
  return byte >= 0 ? utf8ToUtf16(editing.text, byte) : editing.text.length;
}

/** Layout props for re-measuring a committed layer in the engine. */
function reEditPropsJson(layer: TextLayer): string {
  return JSON.stringify({
    text: layer.text,
    fontFamily: layer.fontFamily,
    fontSize: layer.fontSize,
    fontWeight: layer.fontWeight,
    fontStyle: layer.fontStyle,
    color: [layer.color.r / 255, layer.color.g / 255, layer.color.b / 255, layer.color.a],
    lineHeight: layer.lineHeight,
    letterSpacing: layer.letterSpacing,
    paragraphSpacing: layer.paragraphSpacing,
    textAlign: layer.textAlign,
    areaWidth: layer.width ?? null,
    vertical: layer.vertical ?? false,
  });
}

/** Slack (document px) around the edited text that still counts as a click inside it. */
const EDIT_HIT_SLOP = 2;

/**
 * True when a click lands on the text being edited. Transformed text is tested
 * against its layout box in layout space, so a click in the empty corners of
 * a rotated layer's texture still commits.
 */
function isInsideEditedText(editing: TextEditingState, layer: TextLayer, canvasPos: Point): boolean {
  const engine = getEngine();
  if (!engine) return false;
  if (editing.matrix) {
    const b = textLayoutBounds(engine, editing.layerId);
    if (b.length !== 4 || !(b[2]! > 0) || !(b[3]! > 0)) return false;
    const frame = {
      anchor: { x: editing.bounds.x, y: editing.bounds.y },
      matrix: editing.matrix,
      box: { x: b[0]!, y: b[1]!, width: b[2]!, height: b[3]! },
    };
    return frameContains(frame, canvasPos, EDIT_HIT_SLOP);
  }
  // Hit-test against the live GPU texture bounds — during editing the layer's
  // `text` field is still empty (the buffer lives in `textEditing`), so
  // hitTestTextLayer would compute a zero-width box.
  const dims = getLayerTextureDimensions(engine, editing.layerId);
  const texW = dims && dims.length >= 2 ? dims[0]! : 0;
  const texH = dims && dims.length >= 2 ? dims[1]! : 0;
  return texW > 1 && texH > 1
    && canvasPos.x >= layer.x - EDIT_HIT_SLOP && canvasPos.x <= layer.x + texW + EDIT_HIT_SLOP
    && canvasPos.y >= layer.y - EDIT_HIT_SLOP && canvasPos.y <= layer.y + texH + EDIT_HIT_SLOP;
}

/**
 * Derive a layer name from the text content: collapse whitespace to spaces,
 * strip surrounding whitespace, cap at 16 characters. Falls back to "Text"
 * when the input has no non-whitespace characters (commitTextEditing
 * removes empty-text layers before we get here, but the helper stays safe
 * for callers that reuse it).
 */
export function textLayerNameFromContent(text: string): string {
  const collapsed = text.replace(/\s+/g, ' ').trim();
  if (collapsed.length === 0) return 'Text';
  // Trim again after the cut: a cut that lands after a word ends in a space (#1776).
  return collapsed.length > 16 ? collapsed.slice(0, 16).trimEnd() : collapsed;
}

/**
 * Name for a text layer after a commit. New layers and layers whose name still
 * matches the auto-derived name of their previous text follow the new text;
 * a name the user chose is kept (#1001).
 */
export function committedTextLayerName(
  isNew: boolean,
  currentName: string,
  previousText: string,
  nextText: string,
): string {
  // trimEnd: names auto-derived before #1776 kept a trailing space.
  const isAutoNamed = isNew || currentName.trimEnd() === textLayerNameFromContent(previousText);
  return isAutoNamed ? textLayerNameFromContent(nextText) : currentName;
}

function currentTransformOf(layers: readonly Layer[], layerId: string): TextLayer['transform'] {
  const layer = layers.find((l) => l.id === layerId);
  return layer?.type === 'text' ? layer.transform : undefined;
}

/**
 * A new layer's first commit is one undo step: its deferred "Add Text Layer"
 * row already holds the state before the layer, so a "Text" row on top would
 * only let an undo stop at the empty layer (#1971). Once that row has been
 * recorded mid-session (an undo or redo while typing), the commit needs its own.
 */
function recordTextCommitHistory(editing: TextEditingState): void {
  const editorState = useEditorStore.getState();
  if (editing.isNew && isDeferredHistoryEntryFor(editing.layerId)) {
    discardPreEdit();
    editorState.recordDeferredHistory();
    return;
  }
  editorState.pushHistory('Text', takePreEdit(editing.layerId) ?? undefined);
}

/** Commit the current text editing session: render text to pixels and update the layer. */
export function commitTextEditing(): void {
  const uiState = useUIStore.getState();
  const editing = uiState.textEditing;
  if (!editing) return;

  // Clear editing state first to prevent re-entry.
  uiState.commitTextEditing();

  const editorState = useEditorStore.getState();

  const layerExists = editorState.document.layers.some((l) => l.id === editing.layerId);
  if (!layerExists) {
    discardPreEdit();
    editorState.notifyRender();
    return;
  }

  // If no text was entered, just cancel.
  if (editing.text.trim() === '') {
    if (editing.isNew) {
      discardNewTextLayer(editing.layerId);
    } else {
      restorePreEdit(editing.layerId);
      useEditorStore.getState().updateTextLayerProperties(editing.layerId, { visible: editing.originalVisible });
    }
    useEditorStore.getState().notifyRender();
    return;
  }

  const toolSettings = useToolSettingsStore.getState();
  const textColor = toDocumentColor(toolSettings.foregroundColor);
  const colorSpans = normalizeColorSpans(editing.colorSpans, editing.text.length, textColor);

  const areaWidth = editing.bounds.width;
  let finalX = editing.bounds.x;
  let finalY = editing.bounds.y;
  let finalTransform = currentTransformOf(editorState.document.layers, editing.layerId);

  // Check if this text layer is bound to a path — if so, skip the normal
  // WASM text render (syncPathTextLayers handles the texture) and keep the
  // position the path render gave it: resetting x/y would read as an offset
  // from the path anchor on the next reflow (#981).
  const currentLayer = editorState.document.layers.find((l) => l.id === editing.layerId);
  const isPathText = currentLayer?.type === 'text' && !!(currentLayer as import('../../types').TextLayer).pathId;

  if (isPathText) {
    finalX = currentLayer.x;
    finalY = currentLayer.y;
  } else {
    // Explicitly render text to the GPU texture before pushHistory snapshots it.
    // This ensures the snapshot contains the final text pixels regardless of
    // whether the rAF-driven syncTextLayers loop had time to fire.
    const engine = getEngine();
    if (engine) {
      const text = toolSettings.settings.text;
      const propsJson = JSON.stringify({
        text: editing.text,
        fontFamily: text.fontFamily,
        fontSize: text.fontSize,
        fontWeight: text.fontWeight,
        fontStyle: text.fontStyle,
        color: [textColor.r / 255, textColor.g / 255, textColor.b / 255, textColor.a],
        colorSpans: colorSpansProp(colorSpans),
        lineHeight: text.lineHeight,
        letterSpacing: text.letterSpacing,
        paragraphSpacing: text.paragraphSpacing,
        textAlign: text.align,
        areaWidth: areaWidth ?? null,
        underline: text.underline,
        strikethrough: text.strikethrough,
        vertical: text.vertical,
      });
      if (editing.matrix) {
        const anchor = { x: editing.bounds.x, y: editing.bounds.y };
        const pos = renderTextTransformedToTexture(engine, editing.layerId, propsJson, anchor, editing.matrix);
        if (pos) {
          finalX = pos.x;
          finalY = pos.y;
          finalTransform = textTransformFor(editing.matrix, anchor, pos.x, pos.y);
        }
      } else {
        setTextLayerContent(engine, editing.layerId, propsJson);
        // #757: single WASM call renders + uploads without the JS round-trip.
        const boundsResult = renderTextLayerToTexture(
          engine, editing.layerId, editing.bounds.x, editing.bounds.y,
        );
        if (boundsResult.length === 4) {
          const offsetX = boundsResult[2]!;
          const offsetY = boundsResult[3]!;
          finalX = editing.bounds.x + offsetX;
          finalY = editing.bounds.y + offsetY;
        }
      }
    } else {
      // Fallback: use position set by the last syncTextLayers call if engine unavailable.
      finalX = currentLayer?.x ?? editing.bounds.x;
      finalY = currentLayer?.y ?? editing.bounds.y;
    }
  }

  recordTextCommitHistory(editing);
  toolSettings.addRecentColor(textColor);

  const textForLayer = toolSettings.settings.text;
  toolSettings.addRecentFont(extractFamilyName(textForLayer.fontFamily));
  editorState.updateTextLayerProperties(editing.layerId, {
    text: editing.text,
    name: committedTextLayerName(
      editing.isNew,
      currentLayer?.name ?? '',
      currentLayer?.type === 'text' ? currentLayer.text : '',
      editing.text,
    ),
    fontFamily: textForLayer.fontFamily,
    fontSize: textForLayer.fontSize,
    fontWeight: textForLayer.fontWeight,
    fontStyle: textForLayer.fontStyle,
    color: textColor,
    colorSpans,
    textAlign: textForLayer.align,
    lineHeight: textForLayer.lineHeight,
    letterSpacing: textForLayer.letterSpacing,
    paragraphSpacing: textForLayer.paragraphSpacing,
    width: areaWidth,
    x: finalX,
    y: finalY,
    transform: finalTransform,
    visible: true,
    underline: textForLayer.underline,
    strikethrough: textForLayer.strikethrough,
    vertical: textForLayer.vertical,
  });

  editorState.notifyRender();
}

/** The text layer a Text-tool click at `canvasPos` (outside an edit) would enter editing on, or null when it would create one. */
export function textLayerAt(canvasPos: Point): TextLayer | null {
  const engine = getEngine();
  return hitTestTextLayer(
    useEditorStore.getState().document.layers,
    canvasPos,
    engine ? engineRenderedSize(engine) : undefined,
    engine ? (layer) => measureTextFrame(engine, layer) : undefined,
    getPathTextGlyphBoxes,
  );
}

export function handleTextDown(ctx: InteractionContext): InteractionState | undefined {
  const { canvasPos, activeLayerId, activeLayer } = ctx;
  const uiState = useUIStore.getState();
  const editorState = useEditorStore.getState();

  dragSelectState.active = false;
  editingGesture = false;

  // While editing, a click inside the edited layer moves the caret / selects;
  // a click outside commits. This lets the user reposition within the text
  // instead of always committing on the next click.
  if (uiState.textEditing) {
    const editing = uiState.textEditing;
    const editingLayer = editorState.document.layers.find(
      (l): l is TextLayer => l.id === editing.layerId && l.type === 'text',
    );
    if (editingLayer && isInsideEditedText(editing, editingLayer, canvasPos)) {
      editingGesture = true;
      const pos = hitTestOffset(editing, canvasPos);

      const t = now();
      const isDoubleClick = (ctx.clickDetail ?? 0) >= 2
        || (t - lastClick.time < DOUBLE_CLICK_MS
          && lastClick.layerId === editing.layerId
          && Math.abs(canvasPos.x - lastClick.x) < DOUBLE_CLICK_DIST
          && Math.abs(canvasPos.y - lastClick.y) < DOUBLE_CLICK_DIST);
      lastClick.time = t;
      lastClick.x = canvasPos.x;
      lastClick.y = canvasPos.y;
      lastClick.layerId = editing.layerId;

      if (isDoubleClick) {
        // Double-click selects the word under the caret.
        const [start, end] = wordAt(editing.text, pos);
        uiState.updateTextEditingSelection(editing.text, end, start);
      } else if (ctx.shiftKey) {
        // Shift-click extends the current selection (or starts one).
        const anchor = editing.selectionAnchor ?? editing.cursorPos;
        uiState.updateTextEditingSelection(editing.text, pos, anchor);
        dragSelectState.active = true;
        dragSelectState.anchorPos = anchor;
        dragSelectState.layerId = editing.layerId;
      } else {
        // Plain click places the caret and may begin a drag-select.
        uiState.updateTextEditingSelection(editing.text, pos, null);
        dragSelectState.active = true;
        dragSelectState.anchorPos = pos;
        dragSelectState.layerId = editing.layerId;
      }
      editorState.notifyRender();
      // Return a live state so move/up route back here for the drag-select.
      return {
        drawing: true,
        lastPoint: canvasPos,
        layerId: editing.layerId,
        tool: 'text',
        startPoint: canvasPos,
        layerStartX: editingLayer.x,
        layerStartY: editingLayer.y,
        ...DEFAULT_TRANSFORM_FIELDS,
      };
    }

    // Click outside the edited text commits and stops.
    commitTextEditing();
    return undefined;
  }

  // Click on an existing text layer enters edit mode for it.
  const hitLayer = textLayerAt(canvasPos);
  if (hitLayer) {
    loadTextSettingsFromLayer(hitLayer);
    useToolSettingsStore.getState().setForegroundColor(hitLayer.color);

    editorState.setActiveLayer(hitLayer.id);

    // Drop the cached committed pixel data so the per-frame live preview
    // owns the GPU texture during editing — otherwise syncLayers would
    // re-upload the stale committed bytes on top of each preview frame.
    clearJsPixelData(hitLayer.id);

    // Recover the original click anchor (which `bounds.x/y` represents during
    // editing) from the saved layer's top-left position. commitTextEditing
    // shifts the layer by the engine's offsetX/offsetY; we invert that shift
    // here so re-editing preserves the click anchor semantics.
    //
    // Use the Rust engine for measurement — it uses the same layout/padding as
    // commit time, whereas the JS canvas uses different padding (fontSize*0.5
    // vs 2px), which would give wrong anchor recovery.
    let boundsX = hitLayer.x;
    let boundsY = hitLayer.y;
    let matrix: TextMatrix | null = null;
    const reEditEngine = getEngine();
    const hasReEditContent = !!reEditEngine && hitLayer.text.trim().length > 0;
    if (reEditEngine && hasReEditContent) {
      setTextLayerContent(reEditEngine, hitLayer.id, reEditPropsJson(hitLayer));
    }
    const storedAnchor = textAnchorOf(hitLayer);
    if (storedAnchor) {
      // A transformed layer keeps its anchor, so the text is edited in place
      // with its rotation / scale instead of snapping upright.
      boundsX = storedAnchor.x;
      boundsY = storedAnchor.y;
      matrix = matrixOf(hitLayer.transform);
    } else if (reEditEngine && hasReEditContent) {
      const boundsResult = renderTextLayer(reEditEngine, hitLayer.id);
      if (boundsResult.length === 4) {
        boundsX = hitLayer.x - (boundsResult[2] ?? 0);
        boundsY = hitLayer.y - (boundsResult[3] ?? 0);
      }
    }

    const editingState: TextEditingState = {
      layerId: hitLayer.id,
      bounds: {
        x: boundsX,
        y: boundsY,
        width: hitLayer.width,
        height: null,
      },
      text: hitLayer.text,
      cursorPos: hitLayer.text.length,
      selectionAnchor: null,
      isNew: false,
      originalVisible: hitLayer.visible,
      matrix,
      colorSpans: hitLayer.colorSpans ?? [],
    };
    // The click that enters editing also places the caret, as one made while
    // editing would. Path text finds it on its path layout, without the
    // engine's re-edit layout.
    if (hasReEditContent || hitLayer.pathId) {
      editingState.cursorPos = hitTestOffset(editingState, canvasPos);
    }
    beginEditSession(editingState, hitLayer);
    editorState.notifyRender();
    return undefined;
  }

  // Otherwise, start dragging to create a new text area.
  uiState.setTextDrag({
    startX: canvasPos.x,
    startY: canvasPos.y,
    currentX: canvasPos.x,
    currentY: canvasPos.y,
  });

  return {
    drawing: true,
    lastPoint: canvasPos,
    layerId: activeLayerId,
    tool: 'text',
    startPoint: canvasPos,
    layerStartX: activeLayer.x,
    layerStartY: activeLayer.y,
    ...DEFAULT_TRANSFORM_FIELDS,
  };
}

export function handleTextMove(state: InteractionState, canvasPos: Point): void {
  const uiState = useUIStore.getState();

  // Drag-select inside the edited text: extend the selection to the cursor.
  if (dragSelectState.active) {
    const editing = uiState.textEditing;
    if (!editing || editing.layerId !== dragSelectState.layerId) {
      dragSelectState.active = false;
      return;
    }
    const pos = hitTestOffset(editing, canvasPos);
    uiState.updateTextEditingSelection(editing.text, pos, dragSelectState.anchorPos);
    useEditorStore.getState().notifyRender();
    return;
  }

  if (!state.startPoint) return;
  uiState.setTextDrag({
    startX: state.startPoint.x,
    startY: state.startPoint.y,
    currentX: canvasPos.x,
    currentY: canvasPos.y,
  });
  useEditorStore.getState().notifyRender();
}

export function handleTextUp(state: InteractionState, canvasPos: Point): void {
  // A gesture that began inside the edited text (caret/drag-select/word) only
  // adjusts the selection — it must never fall through to new-layer creation.
  if (editingGesture || dragSelectState.active) {
    dragSelectState.active = false;
    editingGesture = false;
    return;
  }

  if (!state.startPoint) return;

  const uiState = useUIStore.getState();
  const editorState = useEditorStore.getState();
  const toolSettings = useToolSettingsStore.getState();
  const textColor = toDocumentColor(toolSettings.foregroundColor);

  uiState.setTextDrag(null);

  const dx = canvasPos.x - state.startPoint.x;
  const dy = canvasPos.y - state.startPoint.y;
  const isAreaText = Math.abs(dx) > TEXT_DRAG_THRESHOLD || Math.abs(dy) > TEXT_DRAG_THRESHOLD;

  const boundsX = Math.min(state.startPoint.x, canvasPos.x);
  const boundsY = Math.min(state.startPoint.y, canvasPos.y);
  const boundsW = isAreaText ? Math.abs(dx) : null;
  const boundsH = isAreaText ? Math.abs(dy) : null;

  const text = toolSettings.settings.text;
  const newLayer = createTextLayer({
    name: nextDefaultLayerName(editorState.document.layers, 'Text'),
    text: '',
    fontFamily: text.fontFamily,
    fontSize: text.fontSize,
    color: textColor,
  });

  const addedLayer: TextLayer = {
    ...newLayer,
    x: boundsX,
    y: boundsY,
    width: boundsW,
    fontWeight: text.fontWeight,
    fontStyle: text.fontStyle,
    textAlign: text.align,
    vertical: text.vertical,
    visible: true, // GPU renders text preview in real-time
  };
  deferHistoryEntry(editorState.captureHistoryMetadata('Add Text Layer'), newLayer.id);
  editorState.addTextLayer(addedLayer, { recordHistory: false });

  const editingState: TextEditingState = {
    layerId: newLayer.id,
    bounds: {
      x: boundsX,
      y: boundsY,
      width: boundsW,
      height: boundsH,
    },
    text: '',
    cursorPos: 0,
    selectionAnchor: null,
    isNew: true,
    originalVisible: true,
  };
  beginEditSession(editingState, addedLayer);
  editorState.notifyRender();
}
