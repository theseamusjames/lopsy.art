import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { RefreshCw } from 'lucide-react';
import { Slider } from '@lopsy/ui/Slider';
import { useDraggablePanel } from '../../app/hooks/useDraggablePanel';
import { FontPicker } from '../FontPicker/FontPicker';
import {
  ASCII_FILL_MAX_CHARACTERS,
  ASCII_FILL_MAX_SIZE,
  ASCII_FILL_MIN_SIZE,
  ASCII_FILL_ORDERS,
  ASCII_FILL_SLIDER_MAX_SIZE,
  newAsciiFillSeed,
  type AsciiFillChoices,
  type AsciiFillOrder,
  type AsciiFillSettings,
} from '../../filters/ascii-fill';
import styles from './AsciiFillDialog.module.css';

interface AsciiFillDialogProps {
  /** What the dialog opens with: the last fill's settings, or the defaults. */
  initial: AsciiFillChoices;
  onApply: (settings: AsciiFillSettings) => void;
  onCancel: () => void;
  /** Shows the fill on the canvas; resolves with why there is nothing to show, or null. */
  onPreviewChange?: (settings: AsciiFillSettings) => Promise<string | null>;
  onPreviewStart?: () => void;
  onPreviewStop?: () => void;
  /** A family was picked: the chance to start loading it. */
  onFontChange?: (fontFamily: string) => void;
}

export type { AsciiFillDialogProps };

const ORDER_LABELS: Record<AsciiFillOrder, string> = {
  random: 'Random',
  repeat: 'Repeat',
  tile: 'Tile',
};

const PREVIEW_DELAY_MS = 150;

export function AsciiFillDialog({
  initial,
  onApply,
  onCancel,
  onPreviewChange,
  onPreviewStart,
  onPreviewStop,
  onFontChange,
}: AsciiFillDialogProps) {
  const [characters, setCharacters] = useState(initial.characters);
  const [fontFamily, setFontFamily] = useState(initial.fontFamily);
  const [fontSize, setFontSize] = useState(initial.fontSize);
  const [order, setOrder] = useState<AsciiFillOrder>(initial.order);
  const [traceEdges, setTraceEdges] = useState(initial.traceEdges);
  const [seed, setSeed] = useState(newAsciiFillSeed);
  const settings = useMemo<AsciiFillSettings>(
    () => ({ characters, fontFamily, fontSize, order, traceEdges, seed }),
    [characters, fontFamily, fontSize, order, traceEdges, seed],
  );
  const [preview, setPreview] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const previewActiveRef = useRef(false);
  const modalRef = useRef<HTMLDivElement>(null);

  // Enter and Escape are handled on the dialog, so it must hold focus from the moment it opens.
  useEffect(() => {
    modalRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!preview || !onPreviewChange) return;
    let isCurrent = true;
    const timer = setTimeout(() => {
      void onPreviewChange(settings).then((reason) => {
        if (isCurrent) setNotice(reason);
      });
    }, PREVIEW_DELAY_MS);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [settings, preview, onPreviewChange]);

  const startPreview = useCallback(() => {
    previewActiveRef.current = true;
    onPreviewStart?.();
    setPreview(true);
  }, [onPreviewStart]);

  const handlePreviewToggle = useCallback(() => {
    if (!previewActiveRef.current) {
      startPreview();
      return;
    }
    previewActiveRef.current = false;
    onPreviewStop?.();
    setPreview(false);
    setNotice(null);
  }, [startPreview, onPreviewStop]);

  const handleRegenerate = useCallback(() => {
    if (!previewActiveRef.current) startPreview();
    setSeed(newAsciiFillSeed());
  }, [startPreview]);

  const handleFontChange = useCallback((family: string) => {
    setFontFamily(family);
    onFontChange?.(family);
  }, [onFontChange]);

  const handleApply = useCallback(() => {
    if (previewActiveRef.current) {
      previewActiveRef.current = false;
      onPreviewStop?.();
    }
    onApply(settings);
  }, [onApply, onPreviewStop, settings]);

  const handleCancel = useCallback(() => {
    if (previewActiveRef.current) {
      previewActiveRef.current = false;
      onPreviewStop?.();
    }
    onCancel();
  }, [onCancel, onPreviewStop]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    // The font list is a portal: its keys reach this handler through React, not through the dialog's DOM.
    if (!modalRef.current?.contains(e.target as Node)) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      handleApply();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      handleCancel();
    }
  }, [handleApply, handleCancel]);

  const { offset, dragProps } = useDraggablePanel();

  return (
    <div className={`${styles.overlay} ${preview ? styles.overlayTransparent : ''}`} role="presentation">
      <div
        ref={modalRef}
        className={styles.modal}
        role="dialog" aria-modal="true"
        tabIndex={-1}
        aria-label="Fill with ASCII"
        onKeyDown={handleKeyDown}
        style={{ '--drag-x': `${offset.x}px`, '--drag-y': `${offset.y}px` } as React.CSSProperties}
      >
        <div className={styles.header} {...dragProps}>
          <h2>Fill with ASCII</h2>
        </div>
        <div className={styles.body}>
          <div className={styles.field}>
            <span className={styles.fieldLabel} id="ascii-fill-font-label">Font</span>
            <FontPicker value={fontFamily} onChange={handleFontChange} isInModal />
          </div>
          <Slider
            label="Size"
            value={fontSize}
            min={ASCII_FILL_MIN_SIZE}
            max={ASCII_FILL_MAX_SIZE}
            sliderMax={ASCII_FILL_SLIDER_MAX_SIZE}
            step={1}
            suffix="px"
            onChange={setFontSize}
          />
          <div className={styles.field}>
            <label className={styles.fieldLabel} htmlFor="ascii-fill-characters">Characters</label>
            <input
              id="ascii-fill-characters"
              className={styles.textInput}
              type="text"
              value={characters}
              maxLength={ASCII_FILL_MAX_CHARACTERS}
              placeholder="All ASCII characters"
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => setCharacters(e.target.value)}
            />
          </div>
          <div className={styles.field}>
            <label className={styles.fieldLabel} htmlFor="ascii-fill-order">Order</label>
            <select
              id="ascii-fill-order"
              className={styles.select}
              value={order}
              onChange={(e) => setOrder(e.target.value as AsciiFillOrder)}
            >
              {ASCII_FILL_ORDERS.map((value) => (
                <option key={value} value={value}>{ORDER_LABELS[value]}</option>
              ))}
            </select>
          </div>
          <label className={styles.checkLabel}>
            <input
              type="checkbox"
              checked={traceEdges}
              onChange={(e) => setTraceEdges(e.target.checked)}
            />
            Trace edges
          </label>
          {notice && <p className={styles.notice} role="status">{notice}</p>}
        </div>
        <div className={styles.footer}>
          <div className={styles.footerLeft}>
            <label className={styles.previewLabel}>
              <input
                type="checkbox"
                checked={preview}
                onChange={handlePreviewToggle}
                className={styles.previewCheckbox}
              />
              Preview
            </label>
            {order === 'random' && (
              <button
                className={styles.regenerateButton}
                onClick={handleRegenerate}
                type="button"
                title="Regenerate"
                aria-label="Regenerate"
              >
                <RefreshCw size={14} />
              </button>
            )}
          </div>
          <div className={styles.footerButtons}>
            <button className={styles.cancelButton} onClick={handleCancel} type="button">
              Cancel
            </button>
            <button className={styles.applyButton} onClick={handleApply} type="button">
              Apply
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
