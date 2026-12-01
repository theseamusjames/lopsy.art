import type { Page } from '@playwright/test';

/**
 * Counts the GPU textures the page holds: made and not yet destroyed, on
 * WebGPU (`createTexture`, `destroy`) and on WebGL (`createTexture`,
 * `deleteTexture`) alike. Call `countGpuTextures` before the page loads;
 * `liveGpuTextures` then reads the count. A texture dropped without being
 * destroyed still counts, as its memory still does until the collector
 * comes.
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
