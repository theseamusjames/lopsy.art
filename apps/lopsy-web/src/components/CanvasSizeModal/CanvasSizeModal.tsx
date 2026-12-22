import { useId, useState, useCallback } from 'react';
import { useEditorStore } from '../../app/editor-store';
import { formatDimension, toPixels, type DimensionUnit } from '../../utils/dimension-units';
import styles from './CanvasSizeModal.module.css';
import { clampDocumentSide } from '../../utils/document-size';
import { getMaxDocumentSide } from '../../engine-wasm/gpu-limits';
import { anchorWords, CANVAS_ANCHORS, type AnchorX, type AnchorY } from './canvas-anchor';
import { invokeFromUi } from '../../commands/invoke-from-ui';

interface CanvasSizeModalProps {
  onClose: () => void;
}

export function CanvasSizeModal({ onClose }: CanvasSizeModalProps) {
  const fieldId = useId();
  const docWidth = useEditorStore((s) => s.document.width);
  const docHeight = useEditorStore((s) => s.document.height);

  const [unit, setUnit] = useState<DimensionUnit>('px');
  const [dpi, setDpi] = useState('72');
  const [width, setWidth] = useState(String(docWidth));
  const [height, setHeight] = useState(String(docHeight));
  const [anchorX, setAnchorX] = useState<AnchorX>(0.5);
  const [anchorY, setAnchorY] = useState<AnchorY>(0.5);

  const handleUnitChange = useCallback((newUnit: DimensionUnit) => {
    if (newUnit === unit) return;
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
  }, [unit, dpi, width, height]);

  const handleApply = useCallback(() => {
    const dpiNum = Math.max(1, parseInt(dpi, 10) || 72);
    const rawW = parseFloat(width);
    const rawH = parseFloat(height);
    const pxW = Number.isFinite(rawW) ? toPixels(rawW, unit, dpiNum) : docWidth;
    const pxH = Number.isFinite(rawH) ? toPixels(rawH, unit, dpiNum) : docHeight;
    const maxSide = getMaxDocumentSide();
    const w = clampDocumentSide(pxW, maxSide);
    const h = clampDocumentSide(pxH, maxSide);
    invokeFromUi('image.canvas-size', { width: w, height: h, anchor: anchorWords({ x: anchorX, y: anchorY }).join('-') });
    onClose();
  }, [width, height, unit, dpi, anchorX, anchorY, docWidth, docHeight, onClose]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleApply();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  }, [handleApply, onClose]);

  const currentDpi = Math.max(1, parseInt(dpi, 10) || 72);
  const currentDisplay = `${formatDimension(docWidth, unit, currentDpi)} × ${formatDimension(docHeight, unit, currentDpi)} ${unit}`;

  return (
    <div className={styles.overlay} role="presentation">
      <div className={styles.modal} role="dialog" aria-modal="true" aria-label="Canvas Size" onKeyDown={handleKeyDown}>
        <div className={styles.header}>
          <h2>Canvas Size</h2>
        </div>
        <div className={styles.body}>
          <div className={styles.info}>
            Current: {currentDisplay}
          </div>
          <div className={styles.fields}>
            <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor={`${fieldId}-width`}>Width</label>
              <input
                id={`${fieldId}-width`}
                className={styles.fieldInput}
                type="number"
                min="0.01"
                step={unit === 'in' ? '0.01' : '1'}
                value={width}
                onChange={(e) => setWidth(e.target.value)}
              />
            </div>
            <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor={`${fieldId}-height`}>Height</label>
              <input
                id={`${fieldId}-height`}
                className={styles.fieldInput}
                type="number"
                min="0.01"
                step={unit === 'in' ? '0.01' : '1'}
                value={height}
                onChange={(e) => setHeight(e.target.value)}
              />
            </div>
            <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor={`${fieldId}-unit`}>Unit</label>
              <select
                id={`${fieldId}-unit`}
                className={styles.unitSelect}
                aria-label="Unit"
                value={unit}
                onChange={(e) => handleUnitChange(e.target.value as DimensionUnit)}
              >
                <option value="px">Pixels</option>
                <option value="in">Inches</option>
              </select>
            </div>
          </div>
          {unit === 'in' && (
            <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor={`${fieldId}-resolution-dpi`}>Resolution (DPI)</label>
              <input
                id={`${fieldId}-resolution-dpi`}
                className={styles.fieldInput}
                type="number"
                min="1"
                max="1200"
                value={dpi}
                onChange={(e) => setDpi(e.target.value)}
              />
            </div>
          )}
          <div className={styles.anchorSection}>
            <span className={styles.fieldLabel}>Anchor</span>
            <div className={styles.anchorGrid}>
              {CANVAS_ANCHORS.map((pos) => (
                <button
                  key={`${pos.x}-${pos.y}`}
                  type="button"
                  className={`${styles.anchorDot} ${anchorX === pos.x && anchorY === pos.y ? styles.anchorDotActive : ''}`}
                  onClick={() => { setAnchorX(pos.x); setAnchorY(pos.y); }}
                  aria-label={`Anchor ${anchorWords(pos).join(' ')}`}
                  aria-pressed={anchorX === pos.x && anchorY === pos.y}
                />
              ))}
            </div>
          </div>
        </div>
        <div className={styles.footer}>
          <button className={styles.cancelButton} onClick={onClose}>Cancel</button>
          <button className={styles.applyButton} onClick={handleApply}>Apply</button>
        </div>
      </div>
    </div>
  );
}
