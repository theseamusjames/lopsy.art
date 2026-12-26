import { useEffect, useRef } from 'react';
import type { BrushPreset } from '../../types/brush';
import { brushPenSettings } from '../../tools/brush/brush-pen-settings';
import { DEFAULT_BRUSH_TEXTURE_SETTINGS } from '../../tools/brush/brush-texture-settings';
import { drawStrokeLook, type StrokeLook } from './draw-stroke-look';
import styles from './PresetStroke.module.css';

function lookOf(preset: BrushPreset): StrokeLook {
  const pen = brushPenSettings(preset.pen);
  const texture = { ...DEFAULT_BRUSH_TEXTURE_SETTINGS, ...preset.texture };
  return {
    size: preset.size,
    hardness: preset.hardness,
    spacing: preset.spacing,
    opacity: preset.opacity,
    scatter: preset.scatter,
    angle: preset.angle,
    tip: preset.tip,
    sizeJitter: preset.sizeJitter ?? 0,
    hardnessJitter: preset.hardnessJitter ?? 0,
    angleJitter: preset.angleJitter ?? 0,
    opacityJitter: preset.opacityJitter ?? 0,
    speedSize: preset.speedSize ?? 0,
    speedSizeInvert: preset.speedSizeInvert ?? false,
    taper: preset.taper ?? 0,
    isTurnedByStroke: preset.isTurnedByStroke ?? false,
    lightestSize: pen.lightestSize,
    pressureCurve: pen.curve,
    texture: texture.data,
    textureBlendMode: texture.blendMode,
    textureScale: texture.scale,
    textureFill: texture.fill,
    textureSoftness: texture.softness,
    textureHaze: texture.haze,
  };
}

/** For a preset the engine has not been asked to draw: near it, and made only once it is scrolled to. */
function SketchedStroke({ preset }: { readonly preset: BrushPreset }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      observer.disconnect();
      drawStrokeLook(canvas, lookOf(preset), { margin: 20, largest: 0.44, slant: 0.14, bend: 0.75 });
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [preset]);

  return <canvas ref={canvasRef} className={`${styles.stroke} ${styles.sketched}`} />;
}

interface PresetStrokeProps {
  readonly preset: BrushPreset;
  /** The pictures of the built-in presets' strokes, by id; null while they are not known yet. */
  readonly pictures: ReadonlyMap<string, string> | null;
}

/** A stroke the preset draws. */
export function PresetStroke({ preset, pictures }: PresetStrokeProps) {
  const picture = pictures?.get(preset.id);
  if (picture !== undefined) return <img className={styles.stroke} src={picture} alt="" loading="lazy" draggable={false} />;
  if (pictures === null && !preset.isCustom) return <span className={styles.stroke} />;
  return <SketchedStroke preset={preset} />;
}
