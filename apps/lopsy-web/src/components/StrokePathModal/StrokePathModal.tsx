import { useId, useState, useCallback, useEffect, useRef } from 'react';
import { useUIStore } from '../../app/ui-store';
import { useEditorStore } from '../../app/editor-store';
import { useToolSettingsStore } from '../../app/tool-settings-store';
import { invokeFromUi } from '../../commands/invoke-from-ui';
import { colorToCSS } from '../../utils/color';
import { clampStrokePathWidth, MAX_STROKE_PATH_WIDTH, MIN_STROKE_PATH_WIDTH } from './stroke-path-width';
import styles from './StrokePathModal.module.css';

export function StrokePathModal() {
  const fieldId = useId();
  const strokeModalPathId = useUIStore((s) => (s.modal?.kind === 'strokePath' ? s.modal.pathId : null));
  const setStrokeModalPathId = useUIStore((s) => s.setStrokeModalPathId);
  const foregroundColor = useToolSettingsStore((s) => s.foregroundColor);
  const defaultWidth = useToolSettingsStore((s) => s.settings.path.strokeWidth);

  const [width, setWidth] = useState('');
  const widthRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (strokeModalPathId) {
      setWidth(String(defaultWidth));
      requestAnimationFrame(() => widthRef.current?.select());
    }
  }, [strokeModalPathId, defaultWidth]);

  const handleConfirm = useCallback(() => {
    if (!strokeModalPathId) return;
    const editorState = useEditorStore.getState();
    const path = editorState.paths.find((p) => p.id === strokeModalPathId);
    const activeId = editorState.document.activeLayerId;
    if (!path || !activeId) return;

    const strokeWidth = clampStrokePathWidth(parseFloat(width) || 1);
    invokeFromUi('path.stroke', { path: path.id, width: strokeWidth });
    setStrokeModalPathId(null);
  }, [strokeModalPathId, width, setStrokeModalPathId]);

  const handleCancel = useCallback(() => {
    setStrokeModalPathId(null);
  }, [setStrokeModalPathId]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleConfirm();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      handleCancel();
    }
  }, [handleConfirm, handleCancel]);

  if (!strokeModalPathId) return null;

  const swatchStyle = { '--swatch-color': colorToCSS(foregroundColor) } as React.CSSProperties;

  return (
    <div className={styles.overlay} onMouseDown={handleCancel}>
      <div className={styles.modal} role="dialog" aria-modal="true" aria-label="Stroke Path" onMouseDown={(e) => e.stopPropagation()} onKeyDown={handleKeyDown}>
        <div className={styles.header}>
          <h2>Stroke Path</h2>
        </div>
        <div className={styles.body}>
          <div className={styles.field}>
            <label className={styles.fieldLabel} htmlFor={`${fieldId}-width`}>Width</label>
            <div className={styles.fieldRow}>
              <input
                id={`${fieldId}-width`}
                ref={widthRef}
                className={styles.fieldInput}
                type="number"
                min={MIN_STROKE_PATH_WIDTH}
                max={MAX_STROKE_PATH_WIDTH}
                value={width}
                onChange={(e) => setWidth(e.target.value)}
              />
              <span className={styles.unit}>px</span>
            </div>
          </div>
          <div className={styles.field}>
            <span className={styles.fieldLabel}>Color</span>
            <div className={styles.fieldRow}>
              <div className={styles.swatch} style={swatchStyle} />
              <span className={styles.unit}>Foreground</span>
            </div>
          </div>
        </div>
        <div className={styles.footer}>
          <button className={styles.cancelButton} onClick={handleCancel}>Cancel</button>
          <button className={styles.confirmButton} onClick={handleConfirm}>Stroke</button>
        </div>
      </div>
    </div>
  );
}
