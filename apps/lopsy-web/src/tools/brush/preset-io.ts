import type { BrushMarks, BrushPreset, BrushPresetPen, BrushPresetTexture, BrushTextureBlendMode, BrushTextureData, BrushTipData, SubBrush } from '../../types/brush';
import { brushPenSettings } from './brush-pen-settings';
import { brushMarksSaid } from './brush-mark-settings';
import { clampBrushSetting } from './brush-settings';
import { clampBrushTextureSetting, heightSettingsOf } from './brush-texture-settings';

interface SerializedTip {
  width: number;
  height: number;
  data: string;
  kind?: 'alpha' | 'color';
}

interface SerializedSubBrush {
  tip: SerializedTip | null;
  tipPresetId?: string;
  sizeRatio: number;
  hardness: number;
  opacityRatio: number;
  angleOffset: number;
  sizeJitter: number;
  angleJitter: number;
  opacityJitter: number;
}

/** The picture goes along: the reader may not have the texture. */
interface SerializedTexture {
  name: string;
  width: number;
  height: number;
  data: string;
  blendMode: BrushTextureBlendMode;
  scale: number;
  isPaper?: boolean;
  /** These four only for the blend `height`, and the last for `overlay` if it is on. */
  fill?: number;
  softness?: number;
  haze?: number;
  buildUp?: number;
  /** Said only where it is not the usual: `false`, and `true`. */
  isRanked?: boolean;
  startsAnywhere?: boolean;
}

/** Of the marks only those that are on. */
interface SerializedPreset extends Partial<BrushMarks> {
  name: string;
  tip: SerializedTip | null;
  size: number;
  hardness: number;
  spacing: number;
  scatter: number;
  angle: number;
  opacity: number;
  flow: number;
  sizeJitter?: number;
  hardnessJitter?: number;
  angleJitter?: number;
  opacityJitter?: number;
  speedSize?: number;
  speedSizeInvert?: boolean;
  speedSensitivity?: 'low' | 'med' | 'high';
  fade?: number;
  taper?: number;
  wetEdge?: number;
  dryOut?: number;
  pooling?: number;
  isTurnedByStroke?: boolean;
  isSmooth?: boolean;
  tipVariation?: number;
  /** Absent for a brush a pen does nothing to, and in files from before there was this. */
  pen?: BrushPresetPen;
  subBrushes?: SerializedSubBrush[];
  /** Absent in files from before presets had one. */
  texture?: SerializedTexture;
}

function bytesToBase64(bytes: Uint8ClampedArray): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function bytesFromBase64(text: string): Uint8ClampedArray {
  const binary = atob(text);
  const data = new Uint8ClampedArray(binary.length);
  for (let i = 0; i < binary.length; i++) {
    data[i] = binary.charCodeAt(i);
  }
  return data;
}

function tipToJson(tip: BrushTipData): SerializedTip {
  const s: SerializedTip = { width: tip.width, height: tip.height, data: bytesToBase64(tip.data) };
  if (tip.kind === 'color') s.kind = 'color';
  return s;
}

function tipFromJson(s: SerializedTip): BrushTipData {
  const tip: BrushTipData = { width: s.width, height: s.height, data: bytesFromBase64(s.data) };
  if (s.kind === 'color') return { ...tip, kind: 'color' };
  return tip;
}

function subBrushToJson(sub: SubBrush): SerializedSubBrush {
  const s: SerializedSubBrush = {
    tip: sub.tip ? tipToJson(sub.tip) : null,
    sizeRatio: sub.sizeRatio,
    hardness: sub.hardness,
    opacityRatio: sub.opacityRatio,
    angleOffset: sub.angleOffset,
    sizeJitter: sub.sizeJitter,
    angleJitter: sub.angleJitter,
    opacityJitter: sub.opacityJitter,
  };
  if (sub.tipPresetId) s.tipPresetId = sub.tipPresetId;
  return s;
}

function subBrushFromJson(s: SerializedSubBrush): SubBrush {
  const sub: SubBrush = {
    tip: s.tip ? tipFromJson(s.tip) : null,
    sizeRatio: s.sizeRatio,
    hardness: s.hardness,
    opacityRatio: s.opacityRatio,
    angleOffset: s.angleOffset,
    sizeJitter: s.sizeJitter,
    angleJitter: s.angleJitter,
    opacityJitter: s.opacityJitter,
  };
  if (s.tipPresetId) return { ...sub, tipPresetId: s.tipPresetId };
  return sub;
}

function textureToJson({ data, blendMode, scale, isPaper, isRanked, startsAnywhere, ...how }: BrushPresetTexture): SerializedTexture {
  const { buildUp } = heightSettingsOf(how);
  return {
    name: data.name, width: data.width, height: data.height, data: bytesToBase64(data.data), blendMode, scale, isPaper,
    ...(blendMode === 'height' ? heightSettingsOf(how) : {}),
    ...(blendMode === 'overlay' && buildUp ? { buildUp } : {}),
    ...unusual({ isRanked, startsAnywhere }),
  };
}

function unusual({ isRanked, startsAnywhere }: Pick<BrushPresetTexture, 'isRanked' | 'startsAnywhere'>): Pick<BrushPresetTexture, 'isRanked' | 'startsAnywhere'> {
  return { ...(isRanked === false ? { isRanked } : {}), ...(startsAnywhere === true ? { startsAnywhere } : {}) };
}

function isSamePicture(a: BrushTextureData, width: number, height: number, data: Uint8ClampedArray): boolean {
  return a.width === width && a.height === height && a.data.length === data.length && a.data.every((v, i) => v === data[i]);
}

let nextTextureId = 1;

/**
 * A preset's texture. One that is in `known` already is that one, so that
 * brushes which share a paper still do; a new one is added to `known`. A
 * texture that makes no sense is left off, and the brush kept.
 */
function textureFromJson(s: SerializedTexture, known: BrushTextureData[]): BrushPresetTexture | undefined {
  const data = bytesFromBase64(s.data);
  if (data.length === 0 || data.length !== s.width * s.height) return undefined;
  let picture = known.find((t) => isSamePicture(t, s.width, s.height, data));
  if (!picture) {
    // The prefix is what makes it one a person may delete.
    picture = { id: `texture-custom-import-${nextTextureId++}`, name: s.name || 'Texture', width: s.width, height: s.height, data };
    known.push(picture);
  }
  const isBlend = s.blendMode === 'subtract' || s.blendMode === 'overlay' || s.blendMode === 'height';
  return {
    data: picture,
    blendMode: isBlend ? s.blendMode : 'multiply',
    scale: clampBrushTextureSetting('scale', typeof s.scale === 'number' ? s.scale : 100),
    isPaper: s.isPaper === true,
    ...heightSettingsOf(s),
    ...unusual(s),
  };
}

let nextImportId = 1;

/** The text of a `lopsy-brushes.json`. */
export function presetsToJson(presets: readonly BrushPreset[]): string {
  const serialized: SerializedPreset[] = presets.map((p) => ({
    name: p.name,
    tip: p.tip ? tipToJson(p.tip) : null,
    size: p.size,
    hardness: p.hardness,
    spacing: p.spacing,
    scatter: p.scatter,
    angle: p.angle,
    opacity: p.opacity,
    flow: p.flow,
    sizeJitter: p.sizeJitter,
    hardnessJitter: p.hardnessJitter,
    angleJitter: p.angleJitter,
    opacityJitter: p.opacityJitter,
    speedSize: p.speedSize,
    speedSizeInvert: p.speedSizeInvert,
    speedSensitivity: p.speedSensitivity,
    fade: p.fade,
    taper: p.taper,
    wetEdge: p.wetEdge,
    dryOut: p.dryOut,
    pooling: p.pooling,
    isTurnedByStroke: p.isTurnedByStroke,
    isSmooth: p.isSmooth,
    tipVariation: p.tipVariation,
    ...brushMarksSaid(p),
    pen: p.pen,
    subBrushes: p.subBrushes?.map(subBrushToJson),
    texture: p.texture && textureToJson(p.texture),
  }));

  return JSON.stringify({ version: 1, presets: serialized }, null, 2);
}

export function exportPresets(presets: readonly BrushPreset[]): void {
  if (presets.length === 0) return;
  const blob = new Blob([presetsToJson(presets)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'lopsy-brushes.json';
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * The presets in the text of a `lopsy-brushes.json`; throws if it is not one.
 * Of the textures, those in `knownTextures` are not made a second time.
 */
export function presetsFromJson(text: string, knownTextures: readonly BrushTextureData[] = []): BrushPreset[] {
  const textures = [...knownTextures];
  const parsed = JSON.parse(text) as { version: number; presets: SerializedPreset[] };
  return parsed.presets.map((s) => ({
    id: `imported-${nextImportId++}`,
    name: s.name,
    tip: s.tip ? tipFromJson(s.tip) : null,
    size: s.size,
    hardness: s.hardness,
    spacing: s.spacing,
    scatter: s.scatter,
    angle: s.angle,
    opacity: s.opacity,
    flow: s.flow,
    isCustom: true,
    sizeJitter: s.sizeJitter,
    hardnessJitter: s.hardnessJitter,
    angleJitter: s.angleJitter,
    opacityJitter: s.opacityJitter,
    speedSize: s.speedSize,
    speedSizeInvert: s.speedSizeInvert,
    speedSensitivity: s.speedSensitivity,
    fade: s.fade,
    taper: s.taper,
    wetEdge: s.wetEdge,
    dryOut: s.dryOut === undefined ? undefined : clampBrushSetting('dryOut', s.dryOut),
    pooling: s.pooling === undefined ? undefined : clampBrushSetting('pooling', s.pooling),
    isTurnedByStroke: s.isTurnedByStroke === true || undefined,
    isSmooth: s.isSmooth === true || undefined,
    tipVariation: s.tipVariation === undefined ? undefined : clampBrushSetting('tipVariation', s.tipVariation),
    ...brushMarksSaid(s),
    pen: s.pen && brushPenSettings(s.pen),
    subBrushes: s.subBrushes?.map(subBrushFromJson),
    texture: s.texture && textureFromJson(s.texture, textures),
  }));
}

export async function importPresetsFromFile(
  file: File,
  onAddPresets: (presets: BrushPreset[]) => void,
  knownTextures: readonly BrushTextureData[] = [],
): Promise<number> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const presets = presetsFromJson(reader.result as string, knownTextures);
        onAddPresets(presets);
        resolve(presets.length);
      } catch {
        resolve(0);
      }
    };
    reader.readAsText(file);
  });
}
