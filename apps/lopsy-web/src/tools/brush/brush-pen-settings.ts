/**
 * Per-tool settings slice for what a pen does to the Brush.
 *
 * Every field is "nothing" by default, and a brush whose fields all are is
 * drawn the same by a pen as by a mouse. A mouse or a finger draws the brush at
 * its set size and opacity unless one of the `mouse…` fields has it press
 * otherwise.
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
  /** Ends close to a point: pressure is evened out, the last of it leaves no width, and a pen lifted on its way comes off along it. */
  isPointed: boolean;
  /** Percent of full pressure that what measures none, a mouse or a finger, is taken to press with. */
  mousePressure: number;
  /** Percent: how much harder than that a slow hand presses, and how much lighter a fast one. */
  mouseSpeed: number;
  /** Percent: how much its stroke is pressed in at the start and lifted off at the end. */
  mouseTaper: number;
  /** Percent of the brush's size: over what length. The end trails the pointer by it until the button is up. */
  mouseTaperLength: number;
  /** With what has no lean the tip turns with the stroke instead, `mouseAngle` degrees further than the brush's angle. */
  mouseTurns: boolean;
  mouseAngle: number;
}

export const DEFAULT_BRUSH_PEN_SETTINGS: BrushPenSettings = {
  lightestSize: 100,
  lightestOpacity: 100,
  flatSize: 100,
  isTurnedByPen: false,
  curve: 60,
  isPointed: false,
  mousePressure: 100,
  mouseSpeed: 0,
  mouseTaper: 0,
  mouseTaperLength: 150,
  mouseTurns: false,
  mouseAngle: 0,
};

const RANGES = {
  lightestSize: [0, 100],
  lightestOpacity: [0, 100],
  flatSize: [100, 500],
  curve: [20, 300],
  mousePressure: [1, 100],
  mouseSpeed: [0, 100],
  mouseTaper: [0, 100],
  mouseTaperLength: [20, 400],
  mouseAngle: [0, 360],
} as const;

export function clampBrushPenSetting<K extends keyof BrushPenSettings>(key: K, value: BrushPenSettings[K]): BrushPenSettings[K] {
  if (key === 'isTurnedByPen' || key === 'isPointed' || key === 'mouseTurns') return (value === true) as BrushPenSettings[K];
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
    isPointed: clampBrushPenSetting('isPointed', all.isPointed),
    mousePressure: clampBrushPenSetting('mousePressure', all.mousePressure),
    mouseSpeed: clampBrushPenSetting('mouseSpeed', all.mouseSpeed),
    mouseTaper: clampBrushPenSetting('mouseTaper', all.mouseTaper),
    mouseTaperLength: clampBrushPenSetting('mouseTaperLength', all.mouseTaperLength),
    mouseTurns: clampBrushPenSetting('mouseTurns', all.mouseTurns),
    mouseAngle: clampBrushPenSetting('mouseAngle', all.mouseAngle),
  };
}

/** Whether a pen changes anything; a curve alone does not. */
export function isChangedByPen(pen: BrushPenSettings): boolean {
  return pen.lightestSize < 100 || pen.lightestOpacity < 100 || pen.flatSize > 100 || pen.isTurnedByPen || pen.isPointed;
}

/** Whether a mouse draws otherwise than the brush as it is set. */
export function isMousePressing(pen: BrushPenSettings): boolean {
  return pen.mousePressure < 100 || pen.mouseSpeed > 0 || pen.mouseTaper > 0 || pen.mouseTurns;
}
