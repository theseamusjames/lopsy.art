import type { RecipeValues } from '@lopsy/photos-core/library/recipe';
import { useRef, useState, type ReactNode, type RefObject } from 'react';
import { MAX_SPOTS, addSpot, liveSpots, type BrushStrokeShape, type Recipe } from '@lopsy/photos-core/library/recipe';
import { newShortId } from '@lopsy/photos-core/library/ids';
import { docToSource, type AreaFrame } from '../../engine/areas';
import { offsetFromDoc, spotToDoc } from '../../engine/spots';
import type { DevelopEngine } from '../../engine/develop-engine';
import { showToast } from '../../app/toasts';
import { clientToDoc, docScale, isOnDocument, type DocumentSize, type StageBox } from '../stage-point';
import { BrushCursor } from '../strokes/BrushCursor/BrushCursor';
import { useStrokePainting, type StrokePainting } from '../strokes/use-stroke-painting';
import { cleanSpotSettings, fallbackOffset, placeLabel, shapeFromStroke, sizeToRadius, steppedSpotSize, type SpotToolSettings } from '../spot-edit';
import { usePhotoTask } from '../use-photo-task';
import { createToolSettings, useToolSettings, type ToolSettingsStore } from './tool-settings';

/** Where the spot tool's settings are kept on the device. */
const SETTINGS_KEY = 'photonamous.spot-tool';

function loadSettings(): SpotToolSettings {
  try {
    return cleanSpotSettings(JSON.parse(globalThis.localStorage?.getItem(SETTINGS_KEY) ?? 'null'));
  } catch {
    return cleanSpotSettings(null);
  }
}

function saveSettings(settings: SpotToolSettings): void {
  try {
    globalThis.localStorage?.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Storage is full or off: the settings still hold for this visit.
  }
}

export interface SpotToolOptions {
  readonly stageRef: RefObject<HTMLElement | null>;
  readonly canvasRef: RefObject<HTMLCanvasElement | null>;
  readonly engine: DevelopEngine | null;
  /** Names the photo on show: a spot whose source search answers after another photo is shown is dropped. */
  readonly photoKey: string;
  /** Whether the photo takes new spots now: Spot fixes open, nothing else drawn over the photo, not Before. */
  readonly isActive: boolean;
  /** The recipe a new spot is added to (the saved one). */
  readonly recipe: Recipe;
  readonly box: StageBox | null;
  readonly docSize: DocumentSize | null;
  readonly frame: AreaFrame | null;
  readonly onCommit: (changes: RecipeValues, label: string) => void;
  /** A spot was placed: it is the selected one. */
  readonly onPlaced: (id: string) => void;
  readonly announce: (text: string) => void;
  /** The tool's settings, set in the Spot fixes panel (`useSpotSettings`). */
  readonly tool: SpotSettings;
}

export interface SpotSettings {
  readonly settings: SpotToolSettings;
  /** While Size or Feather is dragged, the brush shows at the photo's middle. */
  readonly isSliding: boolean;
  readonly onSettingsChange: (settings: SpotToolSettings, isSliding: boolean) => void;
  /** [ and ]: one size smaller or larger. */
  readonly stepSize: (direction: -1 | 1) => void;
}

/** The spot tool's settings for one Edit view, as the device kept them: the panel sets them, the tool on the photo places with them. */
export function createSpotSettings(): ToolSettingsStore<SpotToolSettings> {
  return createToolSettings(loadSettings(), cleanSpotSettings, saveSettings);
}

/** [ and ]: the spot tool one size smaller or larger. */
export function stepSpotSize(store: ToolSettingsStore<SpotToolSettings>, direction: -1 | 1): void {
  store.update((settings) => ({ ...settings, size: steppedSpotSize(settings.size, direction) }));
}

/** The spot tool's settings as the panel and the stage read them. */
export function useSpotSettings(store: ToolSettingsStore<SpotToolSettings>): SpotSettings {
  const { settings, isSliding } = useToolSettings(store);
  return { settings, isSliding, onSettingsChange: store.change, stepSize: (direction) => stepSpotSize(store, direction) };
}

export interface SpotTool {
  readonly painting: StrokePainting;
  readonly isActive: boolean;
  /** The stroke being painted, normalized to the source, to show on the photo; null when none is. */
  readonly painted: BrushStrokeShape | null;
  /** Whether a spot is being placed (its source looked for). */
  readonly isPlacing: boolean;
  readonly cursor: ReactNode;
}

/**
 * Placing spot fixes on the photo: a click puts a circle of the tool's
 * Size there, a drag paints a brushed shape; then the engine looks for the
 * source whose surroundings best match (`findSpotSource`), and the spot is
 * added as one step with that source.
 */
export function useSpotTool({ stageRef, canvasRef, engine, photoKey, isActive, recipe, box, docSize, frame, onCommit, onPlaced, announce, tool }: SpotToolOptions): SpotTool {
  const { settings, isSliding } = tool;
  const [painted, setPainted] = useState<BrushStrokeShape | null>(null);
  const [isPlacing, setIsPlacing] = useState(false);
  const latest = useRef({ recipe, frame, docSize, engine, settings, onCommit, onPlaced, announce });
  latest.current = { recipe, frame, docSize, engine, settings, onCommit, onPlaced, announce };
  const beginTask = usePhotoTask(photoKey);

  const place = async (stroke: BrushStrokeShape) => {
    const { frame: f, docSize: doc, engine: e, settings: s } = latest.current;
    if (!f || !doc) return;
    const shape = shapeFromStroke(stroke, { width: f.sourceWidth, height: f.sourceHeight });
    const fields = { mode: s.mode, shape, dx: 0, dy: 0, feather: s.feather, opacity: s.opacity };
    const docSpot = spotToDoc(fields, f);
    const isCurrent = beginTask();
    setIsPlacing(true);
    let found: { x: number; y: number } | null = null;
    try {
      found = e ? await e.findSpotSource(docSpot) : null;
    } catch (err) {
      console.warn('Photonamous: no source was found for the spot', err);
    } finally {
      setIsPlacing(false);
    }
    // Another photo is on show: the spot was for the one before.
    if (!isCurrent()) return;
    const offset = found ?? fallbackOffset(docSpot, doc);
    const { dx, dy } = offsetFromDoc(docSpot.points[0] ?? { x: 0, y: 0 }, offset, f);
    const id = newShortId();
    const values = addSpot(latest.current.recipe, id, { ...fields, dx, dy });
    if (!values) {
      showToast(`A photo holds ${MAX_SPOTS} spot fixes. Delete one to add another.`);
      return;
    }
    // What it commits through is the Edit view's as it is now: a step made during the search is kept.
    const now = latest.current;
    now.onCommit(values, placeLabel(s.mode));
    now.onPlaced(id);
    now.announce(found ? `${placeLabel(s.mode)} added, with a source chosen nearby` : `${placeLabel(s.mode)} added`);
  };

  // A spot's shape is the brush's whole footprint: it never follows edges.
  const strokeSettings = { size: settings.size, feather: settings.feather, flow: 100, erase: false, edges: false };
  const painting = useStrokePainting({
    stageOrigin: () => stageRef.current?.getBoundingClientRect() ?? null,
    locate: (clientX, clientY, stage) => {
      if (!box || !docSize || !frame) return null;
      const doc = clientToDoc(clientX, clientY, stage, { box, doc: docSize });
      return { source: docToSource(doc, frame), isOnPhoto: isOnDocument(doc, docSize) };
    },
    sourceSize: () => (frame ? { width: frame.sourceWidth, height: frame.sourceHeight } : null),
    settings: strokeSettings,
    canStart: () => {
      if (!isActive || isPlacing) return false;
      if (liveSpots(recipe).length >= MAX_SPOTS) {
        showToast(`A photo holds ${MAX_SPOTS} spot fixes. Delete one to add another.`);
        return false;
      }
      return true;
    },
    onDraft: setPainted,
    onCommit: (stroke) => {
      setPainted(null);
      void place({ ...stroke, s: sizeToRadius(latest.current.settings.size) });
    },
    onCancel: () => setPainted(null),
  });

  const isShown = isActive && box !== null && docSize !== null && frame !== null;
  const radius = isShown ? sizeToRadius(settings.size) * Math.max(frame.sourceWidth, frame.sourceHeight) * docScale({ box, doc: docSize }) : 0;
  const cursor = isShown ? (
    <BrushCursor
      areaRef={stageRef}
      paintRef={canvasRef}
      radius={radius}
      feather={settings.feather}
      previewAt={isSliding ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : null}
    />
  ) : null;

  return { painting, isActive: isShown, painted, isPlacing, cursor };
}
