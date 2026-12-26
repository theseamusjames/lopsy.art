import { getBuiltinBrushTip, listBuiltinBrushTips } from '../../engine-wasm/wasm-bridge';
import { useToolSettingsStore } from '../../app/tool-settings-store';
import type { BrushTextureData, BrushTipData, BrushPreset } from '../../types/brush';
import { MEDIA_BRUSHES, MEDIA_TEXTURE_URLS, MEDIA_TIP_URLS, mediaPreset, picturesOf } from './media-brushes';

/** A tip's coverage is how dark and opaque the picture is; a texture's value is how light. */
async function decodePngToGrayscale(blob: Blob, kind: 'tip' | 'texture'): Promise<BrushTipData> {
  const bitmap = await createImageBitmap(blob);
  const w = bitmap.width;
  const h = bitmap.height;
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const imageData = ctx.getImageData(0, 0, w, h);
  const grayscale = new Uint8ClampedArray(w * h);
  for (let i = 0; i < grayscale.length; i++) {
    const r = imageData.data[i * 4]!;
    const g = imageData.data[i * 4 + 1]!;
    const b = imageData.data[i * 4 + 2]!;
    const a = imageData.data[i * 4 + 3]!;
    const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    grayscale[i] = kind === 'texture' ? lum : Math.round((255 - lum) * (a / 255));
  }
  return { width: w, height: h, data: grayscale };
}

function prettyName(stem: string): string {
  return stem
    .replace(/[-_]/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

let bitmapBrushes: Promise<void> | null = null;
let mediaBrushes: Promise<void> | null = null;

/** The brushes whose tips are in the engine, once. */
export function loadBuiltinBitmapBrushes(): Promise<void> {
  bitmapBrushes ??= addBitmapBrushes();
  return bitmapBrushes;
}

/**
 * The brushes that imitate a medium, once, after those. Their pictures are
 * fetched here, which is most of a megabyte: call it where a person can see or
 * choose them, not at the start.
 */
export function loadMediaBrushes(): Promise<void> {
  mediaBrushes ??= loadBuiltinBitmapBrushes().catch(() => {}).then(addMediaBrushes);
  return mediaBrushes;
}

async function addBitmapBrushes(): Promise<void> {
  const csv = listBuiltinBrushTips();
  const names = csv.split(',').filter(Boolean);
  const presets: BrushPreset[] = [];
  for (const name of names) {
    const pngBytes = getBuiltinBrushTip(name);
    if (!pngBytes) continue;
    const tip = await decodePngToGrayscale(new Blob([new Uint8Array(pngBytes)], { type: 'image/png' }), 'tip');
    presets.push({
      id: `builtin-bitmap-${name}`,
      name: prettyName(name),
      tip,
      size: 30,
      hardness: 100,
      spacing: 1,
      scatter: 0,
      angle: 0,
      opacity: 100,
      flow: 100,
      isCustom: false,
    });
  }

  if (presets.length > 0) {
    useToolSettingsStore.getState().addPresets(presets);
  }
}

/** The pictures `urls` names, each fetched once. */
function pictureLoader<T>(urls: ReadonlyMap<string, string>, make: (name: string, blob: Blob) => Promise<T>) {
  const loading = new Map<string, Promise<T>>();
  return (name: string): Promise<T> => {
    let picture = loading.get(name);
    if (!picture) {
      const url = urls.get(name);
      picture = url === undefined
        ? Promise.reject(new Error(`There is no brush picture called ${name}`))
        : fetch(url).then(async (response) => {
            if (!response.ok) throw new Error(`${name}: ${response.status}`);
            return make(name, await response.blob());
          });
      loading.set(name, picture);
    }
    return picture;
  };
}

async function addMediaBrushes(): Promise<void> {
  const loadTip = pictureLoader(MEDIA_TIP_URLS, (_name, blob) => decodePngToGrayscale(blob, 'tip'));
  const loadTexture = pictureLoader(MEDIA_TEXTURE_URLS, async (name, blob): Promise<BrushTextureData> => {
    const { width, height, data } = await decodePngToGrayscale(blob, 'texture');
    return { id: `texture-${name}`, name: prettyName(name), width, height, data };
  });
  const loads = MEDIA_BRUSHES.map(async ([id, brush]): Promise<BrushPreset | null> => {
    const needed = picturesOf(brush);
    try {
      const tips = new Map(await Promise.all(needed.tips.map(async (n) => [n, await loadTip(n)] as const)));
      const textures = new Map(await Promise.all(needed.textures.map(async (n) => [n, await loadTexture(n)] as const)));
      const found = <T>(map: ReadonlyMap<string, T>, name: string): T => {
        const picture = map.get(name);
        if (picture === undefined) throw new Error(`${name} was not loaded`);
        return picture;
      };
      return mediaPreset(id, brush, { tip: (n) => found(tips, n), texture: (n) => found(textures, n) });
    } catch (error) {
      // One picture that did not arrive takes one brush, not all of them.
      console.warn(`The brush ${brush.name} could not be loaded`, error);
      return null;
    }
  });
  const presets = (await Promise.all(loads)).filter((p) => p !== null);
  if (presets.length > 0) useToolSettingsStore.getState().addPresets(presets);
}
