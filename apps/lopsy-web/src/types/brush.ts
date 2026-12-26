/**
 * Custom brush tip data.
 * - kind 'alpha' (default): grayscale alpha map, 1 byte/pixel (0 = transparent, 255 = full paint).
 * - kind 'color': RGBA color brush, 4 bytes/pixel (premultiplied alpha).
 */
export interface BrushTipData {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
  readonly kind?: 'alpha' | 'color';
}

/** Grayscale tileable texture applied to brush strokes. */
export interface BrushTextureData {
  readonly id: string;
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

/**
 * How a texture takes a dab's paint. The first three weaken it by the texture;
 * for `height` the texture is the paper's height, covered from its peaks down
 * as far as the brush is pressed, at the brush's own opacity.
 */
export type BrushTextureBlendMode = 'multiply' | 'subtract' | 'overlay' | 'height';

/** Additional nozzle that fires alongside the primary brush at each dab position. */
export interface SubBrush {
  readonly tip: BrushTipData | null;
  readonly tipPresetId?: string;
  readonly sizeRatio: number;
  readonly hardness: number;
  readonly opacityRatio: number;
  readonly angleOffset: number;
  readonly sizeJitter: number;
  readonly angleJitter: number;
  readonly opacityJitter: number;
}

/** The texture a preset is drawn through, and how. */
export interface BrushPresetTexture {
  readonly data: BrushTextureData;
  readonly blendMode: BrushTextureBlendMode;
  /** Percent of the texture's own size (10-300). */
  readonly scale: number;
  /** It lies still under every stroke, as a paper's grain does. */
  readonly isPaper?: boolean;
  /** For the blend `height`: percent of the height a full press reaches (10-100). */
  readonly fill?: number;
  /**
   * For `height`: percent of the height over which paint thins to nothing, either
   * way (1-100). A grain has flanks then, and a light touch is paler too.
   */
  readonly softness?: number;
  /** For `height`: percent of the paint that lies in the pits too (0-100). */
  readonly haze?: number;
  /** For `height` and `overlay`: how much strokes over each other fill what one leaves bare (0-100). */
  readonly buildUp?: number;
  /** For `height`: heights count by their order in the picture; `false` has them as bright as they are. */
  readonly isRanked?: boolean;
  /** One that starts with each stroke does so at a place of the stroke's own, not at the picture's middle. */
  readonly startsAnywhere?: boolean;
}

/** What a pen does to a brush. What is left out it does not do. A mouse presses fully, unless `mouse…` says otherwise. */
export interface BrushPresetPen {
  /** Percent of the size left at no pressure (0-100). */
  readonly lightestSize?: number;
  /** Percent of the opacity left at no pressure (0-100). */
  readonly lightestOpacity?: number;
  /** Percent of the size with the pen lying down (100-500). */
  readonly flatSize?: number;
  /** The tip turns to the way the pen leans. */
  readonly isTurnedByPen?: boolean;
  /** What of the pressure is felt: it to the power of a hundredth of this (20-300, 60 if left out). */
  readonly curve?: number;
  /**
   * A stroke's ends close to a point: its pressure is evened out, the last of it leaves
   * no width whatever `lightestSize` says, and a pen lifted on its way comes off along it.
   */
  readonly isPointed?: boolean;
  /**
   * What a mouse, a trackpad or a finger is taken to press with, which measure
   * no pressure. What pressure does the fields above say; a pen ignores these.
   * Percent of full pressure (1-100, 100 if left out).
   */
  readonly mousePressure?: number;
  /** Percent (0-100): how much harder than that a slow hand presses, and how much lighter a fast one. */
  readonly mouseSpeed?: number;
  /** Percent (0-100): how much a stroke is pressed in at its start and lifted off at its end. */
  readonly mouseTaper?: number;
  /** Percent of the brush's size (20-400, 150 if left out): over what length. The end trails the pointer by it until the button is up. */
  readonly mouseTaperLength?: number;
  /** The tip turns with the way the stroke goes, as `isTurnedByStroke` has it; a pen's does not, and may follow its lean. */
  readonly mouseTurns?: boolean;
  /** For `mouseTurns`: degrees (0-360) added to the brush's angle, which is a pen's. */
  readonly mouseAngle?: number;
}

/** How a brush marks beyond its dabs and its texture. Each is off at 0 or `false`; numbers are percent (0-100). */
export interface BrushMarks {
  /** Lines under two pixels wide thin and pale, instead of staying a pixel and a half wide and climbing in steps. */
  readonly fineLines: boolean;
  /** How unevenly each stroke's tip ends along the stroke, so that no two are set down or lift alike. For a tip that is a picture. */
  readonly edgeVariation: number;
  /** How much less paint some of its hairs carry than others: tones along the stroke. */
  readonly streakiness: number;
  /** For a brush that runs dry: how the last of it looks. 0 is ink, whose tracks stay whole and strong; 100 thick paint, in fine, broken, paler scratches. */
  readonly dryLook: number;
  /** How dark a bead the brush leaves where it lifts. */
  readonly liftPooling: number;
  /** How thick its paint lies: light falls on it from the upper left, on the furrows of the brush's hairs. */
  readonly body: number;
  /** For thick paint: how much the tool pushes it aside. Little is a brush; 100 a knife, smooth between two ridges, with a lip where it lifts. */
  readonly push: number;
  /** Strokes of one colour laid while the last is wet (four seconds) are one wash: no seams, one rim round all. */
  readonly isWash: boolean;
}

/** What a built-in brush imitates. */
export type BrushMedium =
  | 'pencil' | 'charcoal' | 'chalk' | 'pastel' | 'pen' | 'marker' | 'watercolor' | 'gouache' | 'acrylic' | 'oil';

/** A saved brush preset with tip shape and stroke parameters. */
export interface BrushPreset extends Partial<BrushMarks> {
  readonly id: string;
  readonly name: string;
  /** null = procedural circle (default round brush). */
  readonly tip: BrushTipData | null;
  readonly size: number;
  readonly hardness: number;
  /** Spacing between dabs as a percentage of brush size (1-200). */
  readonly spacing: number;
  /** Random perpendicular offset as a percentage (0-100). */
  readonly scatter: number;
  /** Brush tip rotation in degrees (0-360). */
  readonly angle: number;
  /** The tip turns with the way the stroke goes, `angle` from it: at 0 its picture's right side leads. */
  readonly isTurnedByStroke?: boolean;
  /** The path is a smooth curve through the pointer's exact positions, for a mouse too. */
  readonly isSmooth?: boolean;
  /**
   * Percent: how differently each stroke has the tip. It is turned over or not
   * and its hairs are moved between its upper and lower side, so that strokes
   * over each other do not lay their streaks in the same places.
   */
  readonly tipVariation?: number;
  readonly opacity: number;
  readonly flow: number;
  /** true for user-created or imported presets; false for built-in. */
  readonly isCustom: boolean;
  /** Only a built-in has one. */
  readonly medium?: BrushMedium;
  // Dynamics (optional for backwards compat with existing presets)
  readonly sizeJitter?: number;
  readonly hardnessJitter?: number;
  readonly angleJitter?: number;
  readonly opacityJitter?: number;
  readonly speedSize?: number;
  readonly speedSizeInvert?: boolean;
  readonly speedSensitivity?: 'low' | 'med' | 'high';
  readonly fade?: number;
  readonly taper?: number;
  /** Percent: how much darker a stroke dries along its rim. */
  readonly wetEdge?: number;
  /** The way until the brush has no paint left, in its own sizes (0-400); 0 for never. */
  readonly dryOut?: number;
  /** Percent: how much ink gathers where a stroke starts and where the hand rests. */
  readonly pooling?: number;
  readonly pen?: BrushPresetPen;
  readonly subBrushes?: SubBrush[];
  /** Absent: choosing the preset takes the texture off. */
  readonly texture?: BrushPresetTexture;
}
