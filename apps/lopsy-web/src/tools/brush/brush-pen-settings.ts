/**
 * Per-tool settings slice for what a pen does to the Brush.
 *
 * Every field is "nothing" by default, and a brush whose fields all are is
 * drawn the same by a pen as by a mouse. A mouse or a finger never reads
 * these: it draws the brush at its set size and opacity.
 */
export interface BrushPenSettings {
  /** Percent of the size left at no pressure. */
  lightestSize: number;
  /** Percent of the opacity left at no pressure. */
  lightestOpacity: number;
  /** Percent of the size with the pen lying down. */
  flatSize: number;
  /** The tip turns to the way the pen leans, from the brush's angle. */
  isTurnedByPen: boolean;
  /** How pressure is felt: the pressure to the power of a hundredth of this. Under 100 a light touch already marks well; over it ends are thin. */
  curve: number;
}

export const DEFAULT_BRUSH_PEN_SETTINGS: BrushPenSettings = {
  lightestSize: 100,
  lightestOpacity: 100,
  flatSize: 100,
  isTurnedByPen: false,
  curve: 60,
};

const RANGES = {
  lightestSize: [0, 100],
  lightestOpacity: [0, 100],
  flatSize: [100, 500],
  curve: [20, 300],
} as const;

export function clampBrushPenSetting<K extends keyof BrushPenSettings>(key: K, value: BrushPenSettings[K]): BrushPenSettings[K] {
  if (key === 'isTurnedByPen') return (value === true) as BrushPenSettings[K];
  const [min, max] = RANGES[key as keyof typeof RANGES];
  const n = value as number;
  return (Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : DEFAULT_BRUSH_PEN_SETTINGS[key]) as BrushPenSettings[K];
}

/** A whole slice from what a preset or a file says of it. */
export function brushPenSettings(said: Partial<BrushPenSettings> | undefined): BrushPenSettings {
  const all = { ...DEFAULT_BRUSH_PEN_SETTINGS, ...said };
  return {
    lightestSize: clampBrushPenSetting('lightestSize', all.lightestSize),
    lightestOpacity: clampBrushPenSetting('lightestOpacity', all.lightestOpacity),
    flatSize: clampBrushPenSetting('flatSize', all.flatSize),
    isTurnedByPen: clampBrushPenSetting('isTurnedByPen', all.isTurnedByPen),
    curve: clampBrushPenSetting('curve', all.curve),
  };
}

/** Whether a pen changes anything; a curve alone does not. */
export function isChangedByPen(pen: BrushPenSettings): boolean {
  return pen.lightestSize < 100 || pen.lightestOpacity < 100 || pen.flatSize > 100 || pen.isTurnedByPen;
}
