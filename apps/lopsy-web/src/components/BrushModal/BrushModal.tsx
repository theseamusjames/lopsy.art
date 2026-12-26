import { useCallback, useEffect, useRef, useState } from 'react';
import { useDraggablePanel } from '../../app/hooks/useDraggablePanel';
import { useToolSettingsStore, abrBrushToPreset } from '../../app/tool-settings-store';
import { useUIStore } from '../../app/ui-store';
import { useEditorStore } from '../../app/editor-store';
import { Slider } from '@lopsy/ui/Slider';
import { AngleControl } from './AngleControl';
import { BrushDabPreview } from './BrushDabPreview';
import { BrushThumbnail } from './BrushThumbnail';
import type { BrushTipData, BrushTextureBlendMode } from '../../types/brush';
import { describeError, notifyError } from '../../app/notifications-store';
import { importPresetsFromFile } from '../../tools/brush/preset-io';
import { docScaledMax } from '../../utils/slider-ranges';
import { BrushStrokePreview } from './BrushStrokePreview';
import { BrushExportModal } from './BrushExportModal';
import styles from './BrushModal.module.css';

type TabKey = 'shape' | 'dynamics' | 'paint' | 'pen' | 'texture' | 'presets' | 'sub-brushes';

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'presets', label: 'Presets' },
  { key: 'shape', label: 'Shape' },
  { key: 'dynamics', label: 'Dynamics' },
  { key: 'paint', label: 'Paint' },
  { key: 'pen', label: 'Pen' },
  { key: 'texture', label: 'Texture' },
  { key: 'sub-brushes', label: 'Sub-Brushes' },
];

let nextTextureId = 1;

export function BrushModal() {
  const textureFileInputRef = useRef<HTMLInputElement>(null);
  const [textureImporting, setTextureImporting] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>('presets');
  const [showExportModal, setShowExportModal] = useState(false);
  const { offset: dragOffset, dragProps: titleDragProps } = useDraggablePanel();

  // Here a person first sees them; the grids show each as it is there.
  useEffect(() => {
    import('../../tools/brush/builtin-brushes').then((m) => m.loadMediaBrushes()).catch(() => {});
  }, []);

  const presets = useToolSettingsStore((s) => s.presets);
  const activePresetId = useToolSettingsStore((s) => s.activePresetId);
  const setActivePreset = useToolSettingsStore((s) => s.setActivePreset);
  const setTipFromPreset = useToolSettingsStore((s) => s.setTipFromPreset);
  const removePreset = useToolSettingsStore((s) => s.removePreset);
  const addPresets = useToolSettingsStore((s) => s.addPresets);
  const saveCurrentAsPreset = useToolSettingsStore((s) => s.saveCurrentAsPreset);
  const setShowBrushModal = useUIStore((s) => s.setShowBrushModal);

  const brushSize = useToolSettingsStore((s) => s.settings.brush.size);
  const brushOpacity = useToolSettingsStore((s) => s.settings.brush.opacity);
  const brushHardness = useToolSettingsStore((s) => s.settings.brush.hardness);
  const brushSpacing = useToolSettingsStore((s) => s.settings.brush.spacing);
  const brushScatter = useToolSettingsStore((s) => s.settings.brush.scatter);
  const brushAngle = useToolSettingsStore((s) => s.settings.brush.angle);
  const isSmooth = useToolSettingsStore((s) => s.settings.brush.isSmooth);
  const tipVariation = useToolSettingsStore((s) => s.settings.brush.tipVariation);
  const brush = useToolSettingsStore((s) => s.settings.brush);
  const isTurnedByStroke = useToolSettingsStore((s) => s.settings.brush.isTurnedByStroke);
  const brushTaper = useToolSettingsStore((s) => s.settings.brush.taper);
  const activeBrushTip = useToolSettingsStore((s) => s.activeBrushTip);

  const setBrushSetting = useToolSettingsStore((s) => s.setBrushSetting);
  const setBrushSize = useCallback((v: number) => setBrushSetting('size', v), [setBrushSetting]);
  const setBrushOpacity = useCallback((v: number) => setBrushSetting('opacity', v), [setBrushSetting]);
  const setBrushHardness = useCallback((v: number) => setBrushSetting('hardness', v), [setBrushSetting]);
  const setBrushSpacing = useCallback((v: number) => setBrushSetting('spacing', v), [setBrushSetting]);
  const setBrushScatter = useCallback((v: number) => setBrushSetting('scatter', v), [setBrushSetting]);
  const setBrushAngle = useCallback((v: number) => setBrushSetting('angle', v), [setBrushSetting]);
  const setBrushTaper = useCallback((v: number) => setBrushSetting('taper', v), [setBrushSetting]);

  const sizeJitter = useToolSettingsStore((s) => s.settings.brushJitter.size);
  const hardnessJitter = useToolSettingsStore((s) => s.settings.brushJitter.hardness);
  const angleJitter = useToolSettingsStore((s) => s.settings.brushJitter.angle);
  const opacityJitter = useToolSettingsStore((s) => s.settings.brushJitter.opacity);
  const speedSize = useToolSettingsStore((s) => s.settings.brushSpeed.size);
  const speedSizeInvert = useToolSettingsStore((s) => s.settings.brushSpeed.sizeInvert);
  const speedSensitivity = useToolSettingsStore((s) => s.settings.brushSpeed.sensitivity);
  const setBrushJitterSetting = useToolSettingsStore((s) => s.setBrushJitterSetting);
  const setSizeJitter = (v: number) => setBrushJitterSetting('size', v);
  const setHardnessJitter = (v: number) => setBrushJitterSetting('hardness', v);
  const setAngleJitter = (v: number) => setBrushJitterSetting('angle', v);
  const setOpacityJitter = (v: number) => setBrushJitterSetting('opacity', v);
  const setBrushSpeedSetting = useToolSettingsStore((s) => s.setBrushSpeedSetting);

  const pen = useToolSettingsStore((s) => s.settings.brushPen);
  const setBrushPenSetting = useToolSettingsStore((s) => s.setBrushPenSetting);

  const textureData = useToolSettingsStore((s) => s.settings.brushTexture.data);
  const textureBlendMode = useToolSettingsStore((s) => s.settings.brushTexture.blendMode);
  const textureScale = useToolSettingsStore((s) => s.settings.brushTexture.scale);
  const texture = useToolSettingsStore((s) => s.settings.brushTexture);
  const isTextureOfPaper = useToolSettingsStore((s) => s.settings.brushTexture.isPaper);
  const textures = useToolSettingsStore((s) => s.brushTextures);
  const setBrushTextureSetting = useToolSettingsStore((s) => s.setBrushTextureSetting);
  const addBrushTexture = useToolSettingsStore((s) => s.addBrushTexture);
  const removeBrushTexture = useToolSettingsStore((s) => s.removeBrushTexture);

  const activeSubBrushes = useToolSettingsStore((s) => s.activeSubBrushes);
  const addSubBrush = useToolSettingsStore((s) => s.addSubBrush);
  const removeSubBrush = useToolSettingsStore((s) => s.removeSubBrush);
  const updateSubBrush = useToolSettingsStore((s) => s.updateSubBrush);

  const activePreset = presets.find((p) => p.id === activePresetId);
  const isActiveCustom = activePreset?.isCustom ?? false;

  const docWidth = useEditorStore((s) => s.document.width);
  const docHeight = useEditorStore((s) => s.document.height);
  const taperMax = docScaledMax(docWidth, docHeight, 2000);
  const sizeMax = docScaledMax(docWidth, docHeight, 2000);

  const handleClose = useCallback(() => {
    setShowBrushModal(false);
  }, [setShowBrushModal]);

  const handleImportClick = useCallback(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.abr,.json';
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      if (file.name.endsWith('.json')) {
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const parsed = JSON.parse(reader.result as string) as { presets: unknown[] };
            if (Array.isArray(parsed.presets)) {
              importPresetsFromFile(file, addPresets, useToolSettingsStore.getState().brushTextures);
            }
          } catch { /* not valid JSON, ignore */ }
        };
        reader.readAsText(file);
      } else {
        handleAbrFile(file);
      }
    };
    input.click();
  }, [addPresets]);

  const handleAbrFile = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onerror = () => notifyError('Failed to read brush file.');
    reader.onload = () => {
      const buffer = reader.result as ArrayBuffer;
      const worker = new Worker(
        new URL('../../tools/brush/abr-worker.ts', import.meta.url),
        { type: 'module' },
      );
      worker.onmessage = (msg: MessageEvent<Array<{ name: string; width: number; height: number; data: Uint8ClampedArray; spacing?: number }>>) => {
        const newPresets = msg.data.map((b) => {
          const tip: BrushTipData = { width: b.width, height: b.height, data: b.data };
          return abrBrushToPreset(b.name, tip, b.spacing);
        });
        addPresets(newPresets);
        worker.terminate();
      };
      worker.onerror = (err) => {
        notifyError(`Failed to parse brush file: ${describeError(err.message ?? err)}`);
        worker.terminate();
      };
      worker.postMessage(buffer, [buffer]);
    };
    reader.readAsArrayBuffer(file);
  }, [addPresets]);

  const handleDelete = useCallback(() => {
    if (activePresetId && isActiveCustom && confirm(`Delete "${activePreset?.name}"?`)) {
      removePreset(activePresetId);
    }
  }, [activePresetId, isActiveCustom, activePreset?.name, removePreset]);

  const handleSavePreset = useCallback(() => {
    const name = prompt('Preset name:');
    if (name) saveCurrentAsPreset(name);
  }, [saveCurrentAsPreset]);



  const handleTextureChange = useCallback((e: React.ChangeEvent<HTMLSelectElement>) => {
    const id = e.target.value;
    if (id === 'none') {
      setBrushTextureSetting('data', null);
    } else {
      const tex = textures.find((t) => t.id === id);
      if (tex) setBrushTextureSetting('data', tex);
    }
  }, [textures, setBrushTextureSetting]);

  const handleBlendModeChange = useCallback((e: React.ChangeEvent<HTMLSelectElement>) => {
    setBrushTextureSetting('blendMode', e.target.value as BrushTextureBlendMode);
  }, [setBrushTextureSetting]);

  const handleTextureImportClick = useCallback(() => {
    textureFileInputRef.current?.click();
  }, []);

  const handleTextureFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setTextureImporting(true);
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) { URL.revokeObjectURL(url); setTextureImporting(false); return; }
      ctx.drawImage(img, 0, 0);
      const imageData = ctx.getImageData(0, 0, img.width, img.height);
      const grayscale = new Uint8ClampedArray(img.width * img.height);
      for (let i = 0; i < grayscale.length; i++) {
        const r = imageData.data[i * 4]!;
        const g = imageData.data[i * 4 + 1]!;
        const b = imageData.data[i * 4 + 2]!;
        grayscale[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      }
      const name = file.name.replace(/\.[^.]+$/, '');
      const tex = { id: `texture-custom-${nextTextureId++}`, name, width: img.width, height: img.height, data: grayscale };
      addBrushTexture(tex);
      setBrushTextureSetting('data', tex);
      URL.revokeObjectURL(url);
      setTextureImporting(false);
    };
    img.onerror = () => { notifyError('Failed to load texture image.'); URL.revokeObjectURL(url); setTextureImporting(false); };
    img.src = url;
    if (textureFileInputRef.current) textureFileInputRef.current.value = '';
  }, [addBrushTexture, setBrushTextureSetting]);

  const handleTextureDelete = useCallback(() => {
    if (textureData && textureData.id.startsWith('texture-custom-')) removeBrushTexture(textureData.id);
  }, [textureData, removeBrushTexture]);

  const isCustomTexture = textureData !== null && textureData.id.startsWith('texture-custom-');

  function renderPanel() {
    switch (activeTab) {
      case 'presets':
        return (
          <>
            <div className={styles.galleryFull}>
              <div className={styles.galleryGrid}>
                {presets.map((preset) => (
                  <button
                    key={preset.id}
                    className={`${styles.presetItem}${preset.id === activePresetId ? ` ${styles.presetItemActive}` : ''}`}
                    onClick={() => setActivePreset(preset.id)}
                    aria-label={`Brush preset: ${preset.name}`}
                    aria-pressed={preset.id === activePresetId}
                    title={preset.name}
                  >
                    <BrushThumbnail preset={preset} size={36} />
                  </button>
                ))}
              </div>
            </div>
            <div className={styles.presetActions}>
              <button className={styles.smallButton} onClick={handleImportClick}>Import</button>
              <button className={styles.smallButton} onClick={handleDelete} disabled={!isActiveCustom}>Delete</button>
            </div>
          </>
        );
      case 'shape':
        return (
          <>
            <div className={styles.galleryStage}>
              <div className={styles.galleryGrid}>
                {presets.map((preset) => (
                  <button
                    key={preset.id}
                    className={`${styles.presetItem}${(preset.tip !== null && activeBrushTip === preset.tip) || (preset.tip === null && activeBrushTip === null && preset.id === activePresetId) ? ` ${styles.presetItemActive}` : ''}`}
                    onClick={() => setTipFromPreset(preset.id)}
                    aria-label={`Brush shape: ${preset.name}`}
                    title={preset.name}
                  >
                    <BrushThumbnail preset={preset} size={36} />
                  </button>
                ))}
              </div>
            </div>
            <div className={styles.sliderSection}>
              {/* #664 — pin drag ranges to a usable interval; text input
                  still accepts up to the document-scaled max. */}
              <Slider label="Size" value={brushSize} min={1} max={sizeMax} sliderMax={300} onChange={setBrushSize} />
              <Slider label="Spacing" value={brushSpacing} min={1} max={200} onChange={setBrushSpacing} />
              <Slider label="Hardness" value={brushHardness} min={0} max={100} onChange={setBrushHardness} />
              <Slider label="Opacity" value={brushOpacity} min={1} max={100} onChange={setBrushOpacity} />
              <Slider label="Taper" value={brushTaper} min={0} max={taperMax} sliderMax={1000} onChange={setBrushTaper} suffix="px" />
            </div>
            <div className={styles.speedToggleRow}>
              <span className={styles.speedToggleLabel}>Path</span>
              <div className={styles.speedToggleGroup} role="group" aria-label="Path">
                {[false, true].map((isCurve) => (
                  <button
                    key={String(isCurve)}
                    className={`${styles.speedToggle}${isSmooth === isCurve ? ` ${styles.speedToggleActive}` : ''}`}
                    aria-pressed={isSmooth === isCurve}
                    onClick={() => setBrushSetting('isSmooth', isCurve)}
                  >
                    {isCurve ? 'Smooth' : 'As drawn'}
                  </button>
                ))}
              </div>
            </div>
            <div className={styles.speedToggleRow}>
              <span className={styles.speedToggleLabel}>Thin lines</span>
              <div className={styles.speedToggleGroup} role="group" aria-label="Thin lines">
                {[false, true].map((isOn) => (
                  <button
                    key={String(isOn)}
                    className={`${styles.speedToggle}${brush.fineLines === isOn ? ` ${styles.speedToggleActive}` : ''}`}
                    aria-pressed={brush.fineLines === isOn}
                    onClick={() => setBrushSetting('fineLines', isOn)}
                  >
                    {isOn ? 'Fade' : 'Stay solid'}
                  </button>
                ))}
              </div>
            </div>
            <div className={styles.angleRow}>
              <AngleControl angle={brushAngle} onAngleChange={setBrushAngle} />
              <div className={styles.speedToggleGroup} role="group" aria-label="Tip direction">
                {[false, true].map((isTurned) => (
                  <button
                    key={String(isTurned)}
                    className={`${styles.speedToggle}${isTurnedByStroke === isTurned ? ` ${styles.speedToggleActive}` : ''}`}
                    aria-pressed={isTurnedByStroke === isTurned}
                    onClick={() => setBrushSetting('isTurnedByStroke', isTurned)}
                  >
                    {isTurned ? 'Turns with the stroke' : 'Fixed'}
                  </button>
                ))}
              </div>
              <BrushDabPreview
                size={brushSize}
                hardness={brushHardness}
                opacity={brushOpacity}
                angle={brushAngle}
                tip={activeBrushTip}
              />
            </div>
          </>
        );
      case 'dynamics':
        return (
          <div className={styles.sliderSection}>
            <Slider label="Scatter" value={brushScatter} min={0} max={100} onChange={setBrushScatter} />
            <Slider label="Size Jitter" value={sizeJitter} min={0} max={100} onChange={setSizeJitter} />
            <Slider label="Hardness Jitter" value={hardnessJitter} min={0} max={100} onChange={setHardnessJitter} />
            <Slider label="Angle Jitter" value={angleJitter} min={0} max={100} onChange={setAngleJitter} />
            <Slider label="Opacity Jitter" value={opacityJitter} min={0} max={100} onChange={setOpacityJitter} />
            <Slider label="Tip Variation" value={tipVariation} min={0} max={100} onChange={(v) => setBrushSetting('tipVariation', v)} />
            <Slider label="Edge Variation" value={brush.edgeVariation} min={0} max={100} onChange={(v) => setBrushSetting('edgeVariation', v)} />
            <Slider label="Speed Size" value={speedSize} min={0} max={speedSizeInvert ? 300 : 100} onChange={(v) => setBrushSpeedSetting('size', v)} />
            <div className={styles.speedToggleRow}>
              <span className={styles.speedToggleLabel}>Faster is</span>
              <div className={styles.speedToggleGroup}>
                <button
                  className={`${styles.speedToggle}${!speedSizeInvert ? ` ${styles.speedToggleActive}` : ''}`}
                  onClick={() => { setBrushSpeedSetting('sizeInvert', false); if (speedSize > 100) setBrushSpeedSetting('size', 100); }}
                >
                  Thinner
                </button>
                <button
                  className={`${styles.speedToggle}${speedSizeInvert ? ` ${styles.speedToggleActive}` : ''}`}
                  onClick={() => setBrushSpeedSetting('sizeInvert', true)}
                >
                  Wider
                </button>
              </div>
              <span className={styles.speedToggleLabel}>Sensitivity</span>
              <div className={styles.speedToggleGroup}>
                <button
                  className={`${styles.speedToggle}${speedSensitivity === 'low' ? ` ${styles.speedToggleActive}` : ''}`}
                  onClick={() => setBrushSpeedSetting('sensitivity', 'low')}
                >
                  Low
                </button>
                <button
                  className={`${styles.speedToggle}${speedSensitivity === 'med' ? ` ${styles.speedToggleActive}` : ''}`}
                  onClick={() => setBrushSpeedSetting('sensitivity', 'med')}
                >
                  Med
                </button>
                <button
                  className={`${styles.speedToggle}${speedSensitivity === 'high' ? ` ${styles.speedToggleActive}` : ''}`}
                  onClick={() => setBrushSpeedSetting('sensitivity', 'high')}
                >
                  High
                </button>
              </div>
            </div>
          </div>
        );
      case 'paint':
        return (
          <div className={styles.sliderSection}>
            <Slider label="Runs Dry" value={brush.dryOut} min={0} max={400} sliderMax={120} onChange={(v) => setBrushSetting('dryOut', v)} suffix="×" />
            <Slider label="Dry Look" value={brush.dryLook} min={0} max={100} onChange={(v) => setBrushSetting('dryLook', v)} disabled={brush.dryOut === 0} />
            <Slider label="Streaks" value={brush.streakiness} min={0} max={100} onChange={(v) => setBrushSetting('streakiness', v)} />
            <Slider label="Pooling" value={brush.pooling} min={0} max={100} onChange={(v) => setBrushSetting('pooling', v)} />
            <Slider label="Pooling at Lift" value={brush.liftPooling} min={0} max={100} onChange={(v) => setBrushSetting('liftPooling', v)} />
            <Slider label="Wet Edges" value={brush.wetEdge} min={0} max={100} onChange={(v) => setBrushSetting('wetEdge', v)} />
            <Slider label="Thickness" value={brush.body} min={0} max={100} onChange={(v) => setBrushSetting('body', v)} />
            <Slider label="Pushed Aside" value={brush.push} min={0} max={100} onChange={(v) => setBrushSetting('push', v)} disabled={brush.body === 0} />
            <div className={styles.speedToggleRow}>
              <span className={styles.speedToggleLabel}>Wet strokes</span>
              <div className={styles.speedToggleGroup} role="group" aria-label="Wet strokes">
                {[false, true].map((isWash) => (
                  <button
                    key={String(isWash)}
                    className={`${styles.speedToggle}${brush.isWash === isWash ? ` ${styles.speedToggleActive}` : ''}`}
                    aria-pressed={brush.isWash === isWash}
                    onClick={() => setBrushSetting('isWash', isWash)}
                    title={isWash ? 'Strokes of one color laid within four seconds are one wash' : 'Every stroke darkens the ones under it'}
                  >
                    {isWash ? 'Merge' : 'Glaze'}
                  </button>
                ))}
              </div>
            </div>
          </div>
        );
      case 'pen':
        return (
          <div className={styles.sliderSection}>
            <p className={styles.penNote}>What is left when a pen presses lightly.</p>
            <Slider label="Lightest Size" value={pen.lightestSize} min={0} max={100} onChange={(v) => setBrushPenSetting('lightestSize', v)} />
            <Slider label="Lightest Opacity" value={pen.lightestOpacity} min={0} max={100} onChange={(v) => setBrushPenSetting('lightestOpacity', v)} />
            <Slider label="Pressure Curve" value={pen.curve} min={20} max={300} onChange={(v) => setBrushPenSetting('curve', v)} />
            <Slider label="Lying Down Size" value={pen.flatSize} min={100} max={500} onChange={(v) => setBrushPenSetting('flatSize', v)} />
            <div className={styles.speedToggleRow}>
              <span className={styles.speedToggleLabel}>Tip</span>
              <div className={styles.speedToggleGroup} role="group" aria-label="Tip direction with a pen">
                {[false, true].map((isTurned) => (
                  <button
                    key={String(isTurned)}
                    className={`${styles.speedToggle}${pen.isTurnedByPen === isTurned ? ` ${styles.speedToggleActive}` : ''}`}
                    aria-pressed={pen.isTurnedByPen === isTurned}
                    onClick={() => setBrushPenSetting('isTurnedByPen', isTurned)}
                  >
                    {isTurned ? 'Turns with the pen' : 'Stays'}
                  </button>
                ))}
              </div>
            </div>
            <div className={styles.speedToggleRow}>
              <span className={styles.speedToggleLabel}>Ends</span>
              <div className={styles.speedToggleGroup} role="group" aria-label="Stroke ends with a pen">
                {[false, true].map((isPointed) => (
                  <button
                    key={String(isPointed)}
                    className={`${styles.speedToggle}${pen.isPointed === isPointed ? ` ${styles.speedToggleActive}` : ''}`}
                    aria-pressed={pen.isPointed === isPointed}
                    onClick={() => setBrushPenSetting('isPointed', isPointed)}
                  >
                    {isPointed ? 'Close to a point' : 'As pressed'}
                  </button>
                ))}
              </div>
            </div>
            <p className={styles.penNote}>What a mouse is taken to press with, as it cannot say.</p>
            <Slider label="Mouse Pressure" value={pen.mousePressure} min={1} max={100} onChange={(v) => setBrushPenSetting('mousePressure', v)} />
            <Slider label="Mouse Speed" value={pen.mouseSpeed} min={0} max={100} onChange={(v) => setBrushPenSetting('mouseSpeed', v)} />
            <Slider label="Mouse Taper" value={pen.mouseTaper} min={0} max={100} onChange={(v) => setBrushPenSetting('mouseTaper', v)} />
            <Slider label="Taper Length" value={pen.mouseTaperLength} min={20} max={400} onChange={(v) => setBrushPenSetting('mouseTaperLength', v)} />
            <div className={styles.speedToggleRow}>
              <span className={styles.speedToggleLabel}>Tip</span>
              <div className={styles.speedToggleGroup} role="group" aria-label="Tip direction with a mouse">
                {[false, true].map((isTurned) => (
                  <button
                    key={String(isTurned)}
                    className={`${styles.speedToggle}${pen.mouseTurns === isTurned ? ` ${styles.speedToggleActive}` : ''}`}
                    aria-pressed={pen.mouseTurns === isTurned}
                    onClick={() => setBrushPenSetting('mouseTurns', isTurned)}
                  >
                    {isTurned ? 'Turns with the stroke' : 'Stays'}
                  </button>
                ))}
              </div>
            </div>
            {pen.mouseTurns && <Slider label="Mouse Angle" value={pen.mouseAngle} min={0} max={360} onChange={(v) => setBrushPenSetting('mouseAngle', v)} suffix="°" />}
          </div>
        );
      case 'texture':
        return (
          <div className={styles.textureSection}>
            <div className={styles.textureRow}>
              <select
                className={styles.select}
                value={textureData?.id ?? 'none'}
                onChange={handleTextureChange}
                title="Brush texture"
              >
                <option value="none">No Texture</option>
                {textures.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
              <button className={styles.smallButton} onClick={handleTextureImportClick} disabled={textureImporting}>
                {textureImporting ? 'Loading...' : 'Import'}
              </button>
              {isCustomTexture && (
                <button className={styles.smallButton} onClick={handleTextureDelete}>Delete</button>
              )}
            </div>
            <input
              ref={textureFileInputRef}
              type="file"
              accept="image/*"
              className={styles.hiddenInput}
              aria-label="Import texture image"
              onChange={handleTextureFileChange}
            />
            {textureData && (
              <>
                <select
                  className={styles.select}
                  value={textureBlendMode}
                  onChange={handleBlendModeChange}
                  title="Texture blend mode"
                >
                  <option value="multiply">Multiply</option>
                  <option value="subtract">Subtract</option>
                  <option value="overlay">Overlay</option>
                  <option value="height">Height</option>
                </select>
                {textureBlendMode === 'height' && (
                  <>
                    <Slider label="Fill" value={texture.fill} min={10} max={100} onChange={(v) => setBrushTextureSetting('fill', v)} />
                    <Slider label="Softness" value={texture.softness} min={1} max={100} onChange={(v) => setBrushTextureSetting('softness', v)} />
                    <Slider label="Haze" value={texture.haze} min={0} max={100} onChange={(v) => setBrushTextureSetting('haze', v)} />
                  </>
                )}
                {(textureBlendMode === 'height' || textureBlendMode === 'overlay') && (
                  <Slider label="Build-up" value={texture.buildUp} min={0} max={100} onChange={(v) => setBrushTextureSetting('buildUp', v)} />
                )}
                {textureBlendMode === 'height' && (
                  <select
                    className={styles.select}
                    value={texture.isRanked ? 'ranked' : 'own'}
                    onChange={(e) => setBrushTextureSetting('isRanked', e.target.value === 'ranked')}
                    title="Texture heights"
                  >
                    <option value="ranked">Heights spread evenly</option>
                    <option value="own">Heights as in the picture</option>
                  </select>
                )}
                <Slider label="Scale" value={textureScale} min={10} max={300} onChange={(v) => setBrushTextureSetting('scale', v)} />
                <select
                  className={styles.select}
                  value={isTextureOfPaper ? 'paper' : texture.startsAnywhere ? 'anywhere' : 'stroke'}
                  onChange={(e) => {
                    setBrushTextureSetting('isPaper', e.target.value === 'paper');
                    setBrushTextureSetting('startsAnywhere', e.target.value === 'anywhere');
                  }}
                  title="Texture position"
                >
                  <option value="stroke">Starts with each stroke</option>
                  <option value="anywhere">Starts anywhere with each stroke</option>
                  <option value="paper">Fixed to the canvas</option>
                </select>
              </>
            )}
          </div>
        );
      case 'sub-brushes':
        return (
          <div className={styles.sliderSection}>
            {activeSubBrushes.map((sub, idx) => (
              <div key={idx} className={styles.textureSection}>
                <div className={styles.textureRow}>
                  <span className={styles.speedToggleLabel}>Sub-Brush {idx + 1}</span>
                  <button className={styles.smallButton} onClick={() => removeSubBrush(idx)}>Remove</button>
                </div>
                <div className={styles.galleryStage}>
                  <div className={styles.galleryGrid}>
                    {presets.map((preset) => (
                      <button
                        key={preset.id}
                        className={`${styles.presetItem}${sub.tipPresetId === preset.id ? ` ${styles.presetItemActive}` : ''}`}
                        onClick={() => updateSubBrush(idx, { tip: preset.tip, tipPresetId: preset.id })}
                        aria-label={`Sub-brush tip: ${preset.name}`}
                        title={preset.name}
                      >
                        <BrushThumbnail preset={preset} size={28} />
                      </button>
                    ))}
                  </div>
                </div>
                <Slider label="Size Ratio" value={Math.round(sub.sizeRatio * 100)} min={10} max={200} onChange={(v) => updateSubBrush(idx, { sizeRatio: v / 100 })} />
                <Slider label="Hardness" value={sub.hardness} min={0} max={100} onChange={(v) => updateSubBrush(idx, { hardness: v })} />
                <Slider label="Opacity Ratio" value={Math.round(sub.opacityRatio * 100)} min={1} max={100} onChange={(v) => updateSubBrush(idx, { opacityRatio: v / 100 })} />
                <Slider label="Angle Offset" value={sub.angleOffset} min={0} max={360} onChange={(v) => updateSubBrush(idx, { angleOffset: v })} />
                <Slider label="Size Jitter" value={sub.sizeJitter} min={0} max={100} onChange={(v) => updateSubBrush(idx, { sizeJitter: v })} />
                <Slider label="Angle Jitter" value={sub.angleJitter} min={0} max={100} onChange={(v) => updateSubBrush(idx, { angleJitter: v })} />
                <Slider label="Opacity Jitter" value={sub.opacityJitter} min={0} max={100} onChange={(v) => updateSubBrush(idx, { opacityJitter: v })} />
              </div>
            ))}
            <button
              className={styles.smallButton}
              onClick={() => addSubBrush({
                tip: null,
                sizeRatio: 0.5,
                hardness: 100,
                opacityRatio: 0.5,
                angleOffset: 0,
                sizeJitter: 0,
                angleJitter: 0,
                opacityJitter: 0,
              })}
            >
              Add Sub-Brush
            </button>
          </div>
        );
    }
  }

  return (
    <div
      className={styles.panel}
      role="dialog"
      aria-label="Brushes"
      style={{ '--drag-x': `${dragOffset.x}px`, '--drag-y': `${dragOffset.y}px` } as React.CSSProperties}
    >
      <div className={styles.titleBar} {...titleDragProps}>
        <span className={styles.titleText}>Brushes</span>
        <button className={styles.closeX} onClick={handleClose} aria-label="Close">&times;</button>
      </div>
      <div className={styles.tabContainer}>
        <div className={styles.tabList} role="listbox" aria-label="Brush settings">
          {TABS.map(({ key, label }) => (
            <div
              key={key}
              className={`${styles.tabItem}${activeTab === key ? ` ${styles.tabItemActive}` : ''}`}
              onClick={() => setActiveTab(key)}
              role="option"
              aria-selected={activeTab === key}
            >
              {label}
            </div>
          ))}
        </div>
        <div className={styles.tabPanel}>
          {renderPanel()}
        </div>
      </div>

      <BrushStrokePreview
        size={brushSize}
        hardness={brushHardness}
        spacing={brushSpacing}
        opacity={brushOpacity}
        scatter={brushScatter}
        angle={brushAngle}
        tip={activeBrushTip}
        sizeJitter={sizeJitter}
        hardnessJitter={hardnessJitter}
        angleJitter={angleJitter}
        opacityJitter={opacityJitter}
        speedSize={speedSize}
        speedSizeInvert={speedSizeInvert}
        taper={brushTaper}
        isTurnedByStroke={isTurnedByStroke}
        lightestSize={pen.lightestSize}
        pressureCurve={pen.curve}
        texture={textureData}
        textureBlendMode={textureBlendMode}
        textureScale={textureScale}
        textureFill={texture.fill}
        textureSoftness={texture.softness}
        textureHaze={texture.haze}
      />
      <div className={styles.footer}>
        <button className={styles.smallButton} onClick={() => setShowExportModal(true)}>Export</button>
        <button className={styles.smallButton} onClick={handleSavePreset}>Save Current</button>
      </div>
      {showExportModal && <BrushExportModal onClose={() => setShowExportModal(false)} />}
    </div>
  );
}
