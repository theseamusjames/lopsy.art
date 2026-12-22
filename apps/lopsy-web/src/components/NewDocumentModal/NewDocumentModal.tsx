import { useId, useState, useCallback, useEffect, useMemo } from 'react';
import type { DocumentColorMode } from '../../types';
import { BrandLinks } from '../BrandLinks/BrandLinks';
import styles from './NewDocumentModal.module.css';
import { clampDocumentSide } from '../../utils/document-size';
import { getMaxDocumentSide } from '../../engine-wasm/gpu-limits';

type Unit = 'px' | 'in';
type BackgroundType = 'white' | 'transparent';

interface Preset {
  name: string;
  width: number;
  height: number;
  unit: Unit;
  dpi: number;
}

interface ClipboardImageInfo {
  width: number;
  height: number;
  blob: Blob;
}

const PRESETS: Preset[] = [
  { name: 'Web 1080p', width: 1920, height: 1080, unit: 'px', dpi: 72 },
  { name: 'Web 720p', width: 1280, height: 720, unit: 'px', dpi: 72 },
  { name: 'Instagram Post', width: 1080, height: 1080, unit: 'px', dpi: 72 },
  { name: 'US Letter', width: 8.5, height: 11, unit: 'in', dpi: 300 },
  { name: 'A4', width: 8.27, height: 11.69, unit: 'in', dpi: 300 },
  { name: '4K UHD', width: 3840, height: 2160, unit: 'px', dpi: 72 },
];

const TIPS = [
  '<kbd>Shift</kbd>-click with the Brush, Pencil or Eraser to draw a straight line from where you last painted. Add <kbd>⌘</kbd> to snap it to 15° angles.',
  'Hold <kbd>⌘</kbd> while dragging a Marquee or Shape to make a perfect square or circle.',
  'Hold <kbd>⌘</kbd> while dragging the Gradient tool to snap its angle to 15° steps.',
  'With nothing selected, <kbd>Option</kbd>-drag with the Move tool to duplicate the layer and move the copy.',
  'While transforming, hold <kbd>⌘</kbd> on a corner handle to scale proportionally, or on the rotate handle to turn in 15° steps.',
  '<kbd>Option</kbd>-click with the Clone Stamp or Healing Brush to pick the spot to sample from.',
  '<kbd>Shift</kbd>-click with the Magic Wand to add to your selection, or <kbd>Option</kbd>-click to subtract from it.',
  '<kbd>⌘</kbd>-click a layer thumbnail to turn that layer’s pixels into a selection.',
  'With symmetry turned on, <kbd>⌘</kbd>-click the canvas to move the center of symmetry.',
  '<kbd>⌘</kbd>-click an anchor with the Pen Tool to switch it between a sharp corner and a smooth curve.',
  'Hold <kbd>Space</kbd> and drag to pan around the canvas without switching tools.',
  'Turn on symmetry in the Brush or Pencil options to paint mirrored or radial strokes all at once.',
  'View → Show Seamless Pattern tiles your canvas so you can check repeating patterns for seams.',
  'Select a group to stack editable adjustments on it — Curves, Levels, Hue/Saturation, Gradient Map and more.',
  'Click the swatch where the rulers meet to change the guide color for different backgrounds.',
  'Open DNG and Fujifilm RAF raw files, as well as PSDs, straight from File → Open.',
  'Import Photoshop ABR brushes: click the brush thumbnail in the Brush options to open the Brushes window.',
  'New features added almost every day!',
  'Lopsy is fully open source. Check our <a href="https://github.com/theseamusjames/lopsy.art" target="_blank" rel="noopener noreferrer">github</a>.',
];

function toPixels(value: number, unit: Unit, dpi: number): number {
  if (unit === 'in') return Math.round(value * dpi);
  return Math.round(value);
}

interface NewDocumentModalProps {
  onCreateDocument: (
    width: number,
    height: number,
    background: BackgroundType,
    colorMode: DocumentColorMode,
    dpi: number,
  ) => void;
  onOpenFile: (file: File) => void;
  onPasteClipboard?: (blob: Blob) => void;
  onCancel?: () => void;
}

export function NewDocumentModal({ onCreateDocument, onOpenFile, onPasteClipboard, onCancel }: NewDocumentModalProps) {
  const fieldId = useId();
  const [width, setWidth] = useState('1920');
  const [height, setHeight] = useState('1080');
  const [unit, setUnit] = useState<Unit>('px');
  const [dpi, setDpi] = useState('72');
  const [background, setBackground] = useState<BackgroundType>('white');
  const [colorMode, setColorMode] = useState<DocumentColorMode>('rgb');
  const [activePreset, setActivePreset] = useState<number | 'clipboard' | null>(0);
  const [clipboardImage, setClipboardImage] = useState<ClipboardImageInfo | null>(null);
  const tip = useMemo(() => TIPS[Math.floor(Math.random() * TIPS.length)], []);
  const maxSide = useMemo(() => getMaxDocumentSide(), []);
  const requestedPx = Math.max(
    toPixels(parseFloat(width) || 0, unit, parseInt(dpi, 10) || 72),
    toPixels(parseFloat(height) || 0, unit, parseInt(dpi, 10) || 72),
  );
  const isOversize = requestedPx > maxSide;

  // Probe clipboard for image data when the modal mounts
  useEffect(() => {
    let cancelled = false;
    navigator.clipboard.read().then(async (items) => {
      for (const item of items) {
        const imageType = item.types.find((t) => t.startsWith('image/'));
        if (imageType) {
          const blob = await item.getType(imageType);
          const bitmap = await createImageBitmap(blob);
          if (!cancelled) {
            setClipboardImage({ width: bitmap.width, height: bitmap.height, blob });
            setActivePreset('clipboard');
            setWidth(String(bitmap.width));
            setHeight(String(bitmap.height));
            setUnit('px');
            setDpi('72');
          }
          bitmap.close();
          return;
        }
      }
    }).catch(() => {
      // Clipboard read not available or denied — no template shown
    });
    return () => { cancelled = true; };
  }, []);

  const handleClipboardPresetClick = useCallback(() => {
    if (!clipboardImage) return;
    setWidth(String(clipboardImage.width));
    setHeight(String(clipboardImage.height));
    setUnit('px');
    setDpi('72');
    setActivePreset('clipboard');
  }, [clipboardImage]);

  const handlePresetClick = useCallback((index: number) => {
    const preset = PRESETS[index];
    if (!preset) return;
    setActivePreset(index);
    setWidth(String(preset.width));
    setHeight(String(preset.height));
    setUnit(preset.unit);
    setDpi(String(preset.dpi));
  }, []);

  const handleUnitChange = useCallback((newUnit: Unit) => {
    const currentDpi = parseInt(dpi, 10) || 72;
    const wNum = parseFloat(width) || 0;
    const hNum = parseFloat(height) || 0;

    if (unit === 'px' && newUnit === 'in') {
      setWidth((wNum / currentDpi).toFixed(2));
      setHeight((hNum / currentDpi).toFixed(2));
    } else if (unit === 'in' && newUnit === 'px') {
      setWidth(String(Math.round(wNum * currentDpi)));
      setHeight(String(Math.round(hNum * currentDpi)));
    }
    setUnit(newUnit);
    setActivePreset(null);
  }, [unit, dpi, width, height]);

  const handleCreate = useCallback(() => {
    if (activePreset === 'clipboard' && clipboardImage && onPasteClipboard) {
      onPasteClipboard(clipboardImage.blob);
      return;
    }
    const wNum = parseFloat(width) || 1;
    const hNum = parseFloat(height) || 1;
    const dpiNum = parseInt(dpi, 10) || 72;
    const pxW = clampDocumentSide(toPixels(wNum, unit, dpiNum), maxSide);
    const pxH = clampDocumentSide(toPixels(hNum, unit, dpiNum), maxSide);
    onCreateDocument(pxW, pxH, background, colorMode, dpiNum);
  }, [width, height, unit, dpi, background, colorMode, onCreateDocument, activePreset, clipboardImage, onPasteClipboard, maxSide]);

  const handleOpenFile = useCallback(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.jpg,.jpeg,.png,.gif,.bmp,.webp,.psd,.dng,.raf,.lopsy';
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) onOpenFile(file);
    };
    input.click();
  }, [onOpenFile]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleCreate();
    } else if (e.key === 'Escape' && onCancel) {
      e.preventDefault();
      onCancel();
    }
  }, [handleCreate, onCancel]);

  return (
    <div className={styles.overlay} role="presentation">
      <div className={styles.brand}>
        <BrandLinks />
      </div>
      <div className={styles.modal} role="dialog" aria-modal="true" aria-label="New Document" onKeyDown={handleKeyDown}>
        <div className={styles.header}>
          <h2>New Document</h2>
        </div>
        <div className={styles.body}>
          <div className={styles.presets}>
            <span className={styles.presetsLabel}>Presets</span>
            <div className={styles.presetGrid}>
              {PRESETS.map((preset, i) => (
                <button
                  key={preset.name}
                  className={`${styles.presetButton} ${i === activePreset ? styles.presetButtonActive : ''}`}
                  onClick={() => handlePresetClick(i)}
                >
                  <span className={styles.presetName}>{preset.name}</span>
                  <span className={styles.presetDims}>
                    {preset.width} × {preset.height} {preset.unit}
                  </span>
                </button>
              ))}
            </div>
            {clipboardImage && (
              <button
                className={`${styles.presetButton} ${styles.clipboardPreset} ${activePreset === 'clipboard' ? styles.presetButtonActive : ''}`}
                onClick={handleClipboardPresetClick}
              >
                <span className={styles.presetName}>From Clipboard</span>
                <span className={styles.presetDims}>
                  {clipboardImage.width} × {clipboardImage.height} px
                </span>
              </button>
            )}
          </div>

          <hr className={styles.divider} />

          <div className={styles.dimensions}>
            <div className={styles.dimensionRow}>
              <div className={styles.field}>
                <label className={styles.fieldLabel} htmlFor={`${fieldId}-width`}>Width</label>
                <input
                  id={`${fieldId}-width`}
                  className={styles.fieldInput}
                  type="number"
                  min="1"
                  step={unit === 'in' ? '0.01' : '1'}
                  value={width}
                  onChange={(e) => { setWidth(e.target.value); setActivePreset(null); }}
                />
              </div>
              <div className={styles.field}>
                <label className={styles.fieldLabel} htmlFor={`${fieldId}-height`}>Height</label>
                <input
                  id={`${fieldId}-height`}
                  className={styles.fieldInput}
                  type="number"
                  min="1"
                  step={unit === 'in' ? '0.01' : '1'}
                  value={height}
                  onChange={(e) => { setHeight(e.target.value); setActivePreset(null); }}
                />
              </div>
              <div className={styles.field}>
                <label className={styles.fieldLabel} htmlFor={`${fieldId}-unit`}>Unit</label>
                <select
                  id={`${fieldId}-unit`}
                  className={styles.unitSelect}
                  value={unit}
                  onChange={(e) => handleUnitChange(e.target.value as Unit)}
                >
                  <option value="px">Pixels</option>
                  <option value="in">Inches</option>
                </select>
              </div>
            </div>

            {isOversize && (
              <p className={styles.sizeWarning} role="status" data-testid="new-doc-size-warning">
                {`${requestedPx.toLocaleString()} px is larger than this device supports. Each side will be limited to ${maxSide.toLocaleString()} px.`}
              </p>
            )}

            {unit === 'in' && (
              <div className={styles.dpiRow}>
                <div className={styles.field}>
                  <label className={styles.fieldLabel} htmlFor={`${fieldId}-resolution-dpi`}>Resolution (DPI)</label>
                  <input
                    id={`${fieldId}-resolution-dpi`}
                    className={styles.fieldInput}
                    type="number"
                    min="1"
                    max="1200"
                    value={dpi}
                    onChange={(e) => { setDpi(e.target.value); setActivePreset(null); }}
                  />
                </div>
              </div>
            )}

            <div className={styles.dpiRow}>
              <div className={styles.field}>
                <label className={styles.fieldLabel} htmlFor={`${fieldId}-color-mode`}>Color Mode</label>
                <select
                  id={`${fieldId}-color-mode`}
                  className={styles.unitSelect}
                  value={colorMode}
                  onChange={(e) => setColorMode(e.target.value as DocumentColorMode)}
                >
                  <option value="rgb">RGB Color</option>
                  <option value="grayscale">Grayscale</option>
                  <option value="cmyk">CMYK Color</option>
                  <option value="lab">Lab Color</option>
                </select>
              </div>
            </div>

            <div className={styles.bgRow}>
              <span className={styles.fieldLabel}>Background</span>
              <label className={styles.bgOption}>
                <input
                  type="radio"
                  name="bg"
                  checked={background === 'white'}
                  onChange={() => setBackground('white')}
                />
                <span className={`${styles.bgSwatch} ${styles.bgSwatchWhite}`} />
                White
              </label>
              <label className={styles.bgOption}>
                <input
                  type="radio"
                  name="bg"
                  checked={background === 'transparent'}
                  onChange={() => setBackground('transparent')}
                />
                <span className={`${styles.bgSwatch} ${styles.bgSwatchTransparent}`} />
                Transparent
              </label>
            </div>
          </div>
        </div>

        <div className={styles.footer}>
          <button className={styles.openFileButton} onClick={handleOpenFile}>
            Open File…
          </button>
          <div className={styles.footerRight}>
            {onCancel && (
              <button className={styles.openFileButton} onClick={onCancel}>
                Cancel
              </button>
            )}
            <button className={styles.createButton} onClick={handleCreate}>
              Create
            </button>
          </div>
        </div>
      </div>
      <div className={styles.tip}>
        <span className={styles.tipIcon}>💡</span>
        <p className={styles.tipText} dangerouslySetInnerHTML={{ __html: `Tip: ${tip}` }} />
      </div>
    </div>
  );
}
