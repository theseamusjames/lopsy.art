import type { Page } from '@playwright/test';

/**
 * Counts what the page does with GPU textures, by wrapping the browser's
 * calls before the page loads; each `count…` function installs its hook
 * and a reader beside it reads the count.
 *
 * `countGpuTextures` and `liveGpuTextures`: the textures the page holds,
 * made and not yet destroyed, on WebGPU (`createTexture`, `destroy`) and on
 * WebGL (`createTexture`, `deleteTexture`) alike. A texture dropped without
 * being destroyed still counts, as its memory still does until the
 * collector comes.
 *
 * `countEmptyTextureImages` and `emptyTextureImages`: the WebGL
 * `texImage2D` calls given no pixels, which is how a texture is allocated
 * without `texStorage2D`. WebKit's GPU process holds more for a texture
 * allocated that way (MEMORY.md, "WebGL pool textures are immutable").
 */
export async function countGpuTextures(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const live = new Set<object>();
    (window as unknown as { __liveGpuTextures: () => number }).__liveGpuTextures = () => live.size;
    const gpu = globalThis as unknown as {
      GPUDevice?: { prototype: { createTexture: (...args: unknown[]) => object } };
      GPUTexture?: { prototype: { destroy: () => void } };
    };
    if (gpu.GPUDevice && gpu.GPUTexture) {
      const create = gpu.GPUDevice.prototype.createTexture;
      gpu.GPUDevice.prototype.createTexture = function (...args) {
        const texture = create.apply(this, args);
        live.add(texture);
        return texture;
      };
      const destroy = gpu.GPUTexture.prototype.destroy;
      gpu.GPUTexture.prototype.destroy = function () {
        live.delete(this);
        destroy.call(this);
      };
    }
    const gl = WebGL2RenderingContext.prototype;
    const create = gl.createTexture;
    gl.createTexture = function () {
      const texture = create.call(this);
      if (texture) live.add(texture);
      return texture;
    };
    const remove = gl.deleteTexture;
    gl.deleteTexture = function (texture) {
      if (texture) live.delete(texture);
      remove.call(this, texture);
    };
  });
}

export const liveGpuTextures = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { __liveGpuTextures: () => number }).__liveGpuTextures());

/**
 * Counts `texImage2D` calls in the form that takes a pixel source
 * (target, level, internalformat, width, height, border, format, type,
 * pixels) with that source null or missing.
 */
export async function countEmptyTextureImages(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let empty = 0;
    (window as unknown as { __emptyTextureImages: () => number }).__emptyTextureImages = () => empty;
    const gl = WebGL2RenderingContext.prototype as unknown as { texImage2D: (...args: unknown[]) => void };
    const texImage2D = gl.texImage2D;
    gl.texImage2D = function (...args: unknown[]) {
      if (args.length === 9 && (args[8] === null || args[8] === undefined)) empty += 1;
      texImage2D.apply(this, args);
    };
  });
}

export const emptyTextureImages = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { __emptyTextureImages: () => number }).__emptyTextureImages());
