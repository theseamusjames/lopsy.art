import type { RecipeValues } from '@lopsy/photos-core/library/recipe';
import { useRef, type ReactNode, type RefObject } from 'react';
import { MAX_STROKES, strokeValues, type MaskComponent } from '@lopsy/photos-core/library/recipe';
import { newShortId } from '@lopsy/photos-core/library/ids';
import { docToSource, type AreaFrame } from '../../engine/areas';
import { showToast } from '../../app/toasts';
import { clientToDoc, docScale, isOnDocument, type DocumentSize, type StageBox } from '../stage-point';
import { cleanStrokeSettings, steppedSize, strokeRadius, type StrokeSettings } from '../strokes/stroke-capture';
import { loadStrokeSettings, saveStrokeSettings } from '../strokes/stroke-settings';
import { createToolSettings, useToolSettings, type ToolSettingsStore } from './tool-settings';
import { useStrokePainting, type StrokePainting } from '../strokes/use-stroke-painting';
import { BrushCursor } from '../strokes/BrushCursor/BrushCursor';

/** Where the mask brush's Size, Feather, Flow and Erase are kept on the device. */
const SETTINGS_KEY = 'photonamous.mask-brush';

export type BrushComponent = Extract<MaskComponent, { readonly kind: 'brush' }>;

/** The brush the photo is painted with: the open mask's selected component, when it is a brush. */
export interface BrushTarget {
  readonly areaId: string;
  readonly component: BrushComponent;
  /** The mask's name, for history steps ("Mask 1: brush stroke"). */
  readonly label: string;
}

export interface MaskBrushOptions {
  readonly stageRef: RefObject<HTMLElement | null>;
  readonly canvasRef: RefObject<HTMLCanvasElement | null>;
  /** Null while the photo cannot be painted on (no brush selected, Before, a tool open, the mask hidden). */
  readonly target: BrushTarget | null;
  /** Where the document is on the stage, its size and its frame on the source: the handles' own. */
  readonly box: StageBox | null;
  readonly docSize: DocumentSize | null;
  readonly frame: AreaFrame | null;
  readonly onDraft: (changes: RecipeValues) => void;
  readonly onCommit: (changes: RecipeValues, label: string) => void;
  readonly onCancel: () => void;
  /** The tool's settings, set in the Mask panel (`useMaskBrushSettings`). */
  readonly brush: MaskBrushSettings;
}

export interface MaskBrushSettings {
  readonly settings: StrokeSettings;
  /** While Size or Feather is dragged, the brush shows at the photo's middle. */
  readonly isSliding: boolean;
  /** From the panel's controls; `isSliding` while Size or Feather is dragged. */
  readonly onSettingsChange: (settings: StrokeSettings, isSliding: boolean) => void;
  /** [ and ]: one size smaller or larger. */
  readonly stepSize: (direction: -1 | 1) => void;
}

/** The mask brush's Size, Feather, Flow and Erase for one Edit view, as the device kept them: the panel sets them, the brush on the photo paints with them. */
export function createMaskBrushSettings(): ToolSettingsStore<StrokeSettings> {
  return createToolSettings(loadStrokeSettings(SETTINGS_KEY), cleanStrokeSettings, (settings) => saveStrokeSettings(SETTINGS_KEY, settings));
}

/** [ and ]: the mask brush one size smaller or larger. */
export function stepBrushSize(store: ToolSettingsStore<StrokeSettings>, direction: -1 | 1): void {
  store.update((settings) => ({ ...settings, size: steppedSize(settings.size, direction) }));
}

/** The mask brush's settings as the panel and the stage read them. */
export function useMaskBrushSettings(store: ToolSettingsStore<StrokeSettings>): MaskBrushSettings {
  const { settings, isSliding } = useToolSettings(store);
  return { settings, isSliding, onSettingsChange: store.change, stepSize: (direction) => stepBrushSize(store, direction) };
}

export interface MaskBrush {
  /** For the stage's pointer handlers. */
  readonly painting: StrokePainting;
  /** Whether the photo is painted on now (the stage hides the system cursor). */
  readonly isActive: boolean;
  /** The brush's ring over the photo; null when not painting. */
  readonly cursor: ReactNode;
}

/**
 * Painting a mask's brush on the photo: the strokes (each drafted while
 * drawn and committed as one step), the cap on strokes, and the ring that
 * shows the brush.
 */
export function useMaskBrush({ stageRef, canvasRef, target, box, docSize, frame, onDraft, onCommit, onCancel, brush }: MaskBrushOptions): MaskBrush {
  const { settings, isSliding } = brush;
  // The stroke under way: its ID and the brush it goes in, fixed when it starts.
  const stroke = useRef<{ readonly id: string; readonly target: BrushTarget } | null>(null);

  const painting = useStrokePainting({
    stageOrigin: () => stageRef.current?.getBoundingClientRect() ?? null,
    locate: (clientX, clientY, stage) => {
      if (!box || !docSize || !frame) return null;
      const doc = clientToDoc(clientX, clientY, stage, { box, doc: docSize });
      return { source: docToSource(doc, frame), isOnPhoto: isOnDocument(doc, docSize) };
    },
    sourceSize: () => (frame ? { width: frame.sourceWidth, height: frame.sourceHeight } : null),
    settings,
    canStart: () => {
      if (!target) return false;
      if (target.component.strokes.length >= MAX_STROKES) {
        showToast(`This brush holds ${MAX_STROKES} strokes. To paint more, add another brush to the mask.`);
        return false;
      }
      stroke.current = { id: newShortId(), target };
      return true;
    },
    onDraft: (shape) => {
      const s = stroke.current;
      if (s) onDraft(strokeValues(s.target.areaId, s.target.component.id, s.id, shape));
    },
    onCommit: (shape) => {
      const s = stroke.current;
      stroke.current = null;
      if (s) onCommit(strokeValues(s.target.areaId, s.target.component.id, s.id, shape), `${s.target.label}: ${shape.e ? 'erase' : 'brush'} stroke`);
    },
    onCancel: () => {
      stroke.current = null;
      onCancel();
    },
  });

  const isActive = target !== null && box !== null && docSize !== null && frame !== null;
  const radius = isActive ? strokeRadius(settings.size) * Math.max(frame.sourceWidth, frame.sourceHeight) * docScale({ box, doc: docSize }) : 0;
  const cursor = isActive ? (
    <BrushCursor
      areaRef={stageRef}
      paintRef={canvasRef}
      radius={radius}
      feather={settings.feather}
      previewAt={isSliding ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : null}
    />
  ) : null;

  return { painting, isActive, cursor };
}
