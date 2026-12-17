import { useEffect, useRef } from 'react';
import { contextOptions } from '../../engine/color-space';
import { usePixelDataVersion } from '../../engine/usePixelDataVersion';
import { requestThumbnailRead, cancelThumbnailRead } from './thumbnail-read-queue';
import { readLayerContentThumbnail } from './layer-thumbnail-read';
import styles from './LayerPanel.module.css';

const THUMB_SIZE = 24;
const MAX_RETRIES = 10;

export interface LayerThumbnailProps {
  layerId: string;
}

export function LayerThumbnail({ layerId }: LayerThumbnailProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Subscribe only to this layer's pixel version — bumps on actual pixel
  // mutation (including stroke-end when clearJsPixelData() removes the
  // JS cache). Subscribing to store-wide renderVersion here used to fire
  // on every brush dab, triggering a full-layer glReadPixels per dab.
  const pixelVersion = usePixelDataVersion(layerId);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let cancelled = false;
    let retries = 0;

    const paint = (thumb: ImageData | null): void => {
      if (cancelled) return;
      const ctx = canvas.getContext('2d', contextOptions);
      if (!ctx) return;
      canvas.width = THUMB_SIZE;
      canvas.height = THUMB_SIZE;
      if (!thumb) {
        ctx.clearRect(0, 0, THUMB_SIZE, THUMB_SIZE);
        if (retries < MAX_RETRIES) {
          retries++;
          requestThumbnailRead(layerId, () => readLayerContentThumbnail(layerId, THUMB_SIZE), paint);
        }
        return;
      }
      const tempCanvas = document.createElement('canvas');
      tempCanvas.width = thumb.width;
      tempCanvas.height = thumb.height;
      const tempCtx = tempCanvas.getContext('2d', contextOptions);
      if (!tempCtx) return;
      tempCtx.putImageData(thumb, 0, 0);
      ctx.clearRect(0, 0, THUMB_SIZE, THUMB_SIZE);
      const scale = Math.min(THUMB_SIZE / thumb.width, THUMB_SIZE / thumb.height);
      const w = thumb.width * scale;
      const h = thumb.height * scale;
      // On whole pixels: at a half-pixel offset a one-pixel strip (a thin
      // stroke's thumbnail) came out at half strength, on one row or two
      // depending on the browser's canvas backend.
      ctx.drawImage(tempCanvas, Math.round((THUMB_SIZE - w) / 2), Math.round((THUMB_SIZE - h) / 2), w, h);
    };

    // The readback is expensive — a synchronous glReadPixels forces a
    // pipeline flush, waiting on every draw call the compositor still has
    // in flight (#741). Route through the coalescing idle-time queue so a
    // burst of layer pixel-version bumps (stroke end, layer switch, undo)
    // pays one stall per tick, off the interactive frame.
    requestThumbnailRead(layerId, () => readLayerContentThumbnail(layerId, THUMB_SIZE), paint);

    return () => {
      cancelled = true;
      cancelThumbnailRead(layerId);
    };
  }, [layerId, pixelVersion]);

  return <canvas ref={canvasRef} className={styles.thumbnailCanvas} />;
}
