import type { BrushMedium, BrushPreset, BrushPresetTexture, BrushTextureBlendMode, BrushTextureData, BrushTipData, SubBrush } from '../../types/brush';

/** In the order the preset grid has them. */
export const MEDIA_FAMILIES = [
  'pencil', 'charcoal', 'chalk', 'pastel', 'pen', 'marker', 'watercolor', 'gouache', 'acrylic', 'oil',
] as const satisfies readonly BrushMedium[];

type SubBrushOfFile = Omit<SubBrush, 'tip' | 'tipPresetId'> & { readonly tip: string | null };

/**
 * A built-in brush that imitates a medium: a preset whose pictures are named
 * instead of held. One file each in `media/`; the file's name is its id.
 */
export interface MediaBrush extends Omit<BrushPreset, 'id' | 'isCustom' | 'medium' | 'flow' | 'tip' | 'texture' | 'subBrushes'> {
  readonly family: (typeof MEDIA_FAMILIES)[number];
  /** Its place in the family. */
  readonly order: number;
  /** A picture of `packages/brush-media/tips`; null for the round brush. */
  readonly tip: string | null;
  readonly texture?: {
    /** A picture of `packages/brush-media/textures`. */
    readonly picture: string;
    readonly blendMode: BrushTextureBlendMode;
    readonly scale: number;
    /** The grain is the paper's: what a dry stick or a wash finds is there for every stroke. */
    readonly isPaper?: boolean;
    /** For the blend `height`: percent of the grain's height a full press reaches (10-100; 75 if left out). */
    readonly fill?: number;
    /** For `height`, percent, as in `BrushPresetTexture`: 1-100 (12 if left out), and 0-100 (0 if left out). */
    readonly softness?: number;
    readonly haze?: number;
    readonly buildUp?: number;
    readonly isRanked?: boolean;
    readonly startsAnywhere?: boolean;
  };
  readonly subBrushes?: readonly SubBrushOfFile[];
}

const FILES = import.meta.glob<MediaBrush>('./media/*.ts', { eager: true, import: 'default' });

function stemOf(path: string): string {
  return path.replace(/^.*\/|\.[^.]+$/g, '');
}

/** Every one of them, by id. A new file is in it by being there. */
export const MEDIA_BRUSHES: ReadonlyArray<readonly [id: string, brush: MediaBrush]> = Object.entries(FILES)
  .map(([path, brush]) => [`builtin-${stemOf(path)}`, brush] as const)
  .sort(([, a], [, b]) =>
    MEDIA_FAMILIES.indexOf(a.family) - MEDIA_FAMILIES.indexOf(b.family) || a.order - b.order || a.name.localeCompare(b.name));

/** Vite serves these; the bundle has only their addresses. */
function urlsByName(files: Record<string, string>): ReadonlyMap<string, string> {
  return new Map(Object.entries(files).map(([path, url]) => [stemOf(path), url]));
}

export const MEDIA_TIP_URLS = urlsByName(import.meta.glob<string>(
  '../../../../../packages/brush-media/tips/*.png', { eager: true, query: '?no-inline', import: 'default' }));
export const MEDIA_TEXTURE_URLS = urlsByName(import.meta.glob<string>(
  '../../../../../packages/brush-media/textures/*.png', { eager: true, query: '?no-inline', import: 'default' }));

export interface MediaPictures {
  readonly tip: (name: string) => BrushTipData;
  readonly texture: (name: string) => BrushTextureData;
}

/** What a media brush needs before it can be a preset. */
export function picturesOf(brush: MediaBrush): { tips: string[]; textures: string[] } {
  const tips = [brush.tip, ...(brush.subBrushes ?? []).map((s) => s.tip)].filter((t) => t !== null);
  return { tips, textures: brush.texture ? [brush.texture.picture] : [] };
}

export function mediaPreset(id: string, brush: MediaBrush, pictures: MediaPictures): BrushPreset {
  const { family, order: _order, tip, texture, subBrushes, ...settings } = brush;
  const pictureOf = (name: string | null) => (name === null ? null : pictures.tip(name));
  return {
    ...settings,
    id,
    tip: pictureOf(tip),
    flow: 100,
    isCustom: false,
    medium: family,
    subBrushes: subBrushes?.map((s) => ({ ...s, tip: pictureOf(s.tip) })),
    texture: texture && mediaTexture(texture, pictures),
  };
}

function mediaTexture({ picture, isPaper, ...how }: NonNullable<MediaBrush['texture']>, pictures: MediaPictures): BrushPresetTexture {
  return { ...how, data: pictures.texture(picture), isPaper: isPaper ?? false };
}
