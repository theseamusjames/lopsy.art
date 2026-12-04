import { useCallback, useEffect } from 'react';
import { useUIStore } from '../../app/ui-store';
import { useEditorStore } from '../../app/editor-store';
import type { DocumentColorMode } from '../../types';
import { pasteOrOpenBlob } from '../../app/paste-or-open';
import { importPsdFile } from '../../io/psd';
import { describeError } from '../../app/notifications-store';
import { formatFromMime } from '@lopsy/tracking/file-error';
import { showIfTooLarge, toastOpenFailure, type OpenAttempt } from '../../app/report-open-failure';
import { confirmShapeSize } from '../../tools/shape/shape-interaction';
import { confirmMarqueeRegion } from '../../tools/marquee/marquee-strategy';
import { defaultMarqueeCorners } from '../../tools/marquee/marquee-region';
import type { Point } from '../../types';
import { NewDocumentModal } from '../NewDocumentModal/NewDocumentModal';
import { ShapeSizeModal } from '../ShapeSizeModal/ShapeSizeModal';
import { MarqueeRegionModal } from '../MarqueeRegionModal/MarqueeRegionModal';
import { BrushModal } from '../BrushModal/BrushModal';
import { StrokePathModal } from '../StrokePathModal/StrokePathModal';
import { Button } from '@lopsy/ui/Button';
import styles from './ModalHost.module.css';
import { ProgressBar } from '@lopsy/ui/ProgressBar';

/**
 * Renders whichever modal is currently open in the ui-store slot. Also
 * centralizes ESC-to-close for dismissible modals so each individual modal
 * component doesn't have to reinvent that effect.
 *
 * The pre-document `NewDocumentModal` render path stays in App.tsx — it
 * needs an app-wide drag/drop wrapper and isn't dismissible, so routing
 * it through here would just add a conditional branch without simplifying
 * anything.
 */
export function ModalHost() {
  const modal = useUIStore((s) => s.modal);
  const closeModal = useUIStore((s) => s.closeModal);

  // ESC closes any modal that has a cancel path. BrushModal and
  // StrokePathModal own their own ESC handling today; we only handle the
  // ones that didn't before to avoid double-firing.
  useEffect(() => {
    if (!modal) return;
    if (
      modal.kind !== 'newDocument' &&
      modal.kind !== 'shapeSize' &&
      modal.kind !== 'marqueeRegion' &&
      modal.kind !== 'adjustmentLayerInfo'
    ) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeModal();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [modal, closeModal]);

  const handleCreateDocument = useCallback(
    (width: number, height: number, background: 'white' | 'transparent', colorMode: DocumentColorMode, dpi: number) => {
      useEditorStore.getState().createDocument(width, height, background === 'transparent', colorMode, dpi);
      closeModal();
    },
    [closeModal],
  );

  /**
   * A failed open or paste from the New Document dialog: one too large for
   * this device closes the dialog, so the message over the canvas that says
   * why is not under it; any other failure is toasted with the dialog left open.
   */
  const reportFailure = useCallback(
    (err: unknown, attempt: OpenAttempt, toast: string) => {
      if (showIfTooLarge(err, attempt)) closeModal();
      else toastOpenFailure(err, attempt, toast);
    },
    [closeModal],
  );

  const handleOpenFile = useCallback(
    (file: File) => {
      const name = file.name.replace(/\.[^.]+$/, '');
      if (/\.psd$/i.test(file.name)) {
        file
          .arrayBuffer()
          .then((buffer) => importPsdFile(new Uint8Array(buffer), name))
          .then(() => closeModal())
          .catch((err) => reportFailure(err, { kind: 'image', name: file.name }, `Failed to import PSD: ${describeError(err)}`));
        return;
      }
      pasteOrOpenBlob(file, name, true)
        .then(() => closeModal())
        .catch((err) => reportFailure(err, { kind: 'image', name: file.name }, `Failed to open file: ${describeError(err)}`));
    },
    [closeModal, reportFailure],
  );

  const handlePasteClipboard = useCallback(
    (blob: Blob) => {
      pasteOrOpenBlob(blob, 'Copied File', true)
        .then(() => closeModal())
        .catch((err) =>
          reportFailure(err, { kind: 'paste', name: null, format: formatFromMime(blob.type) }, `Failed to paste image: ${describeError(err)}`),
        );
    },
    [closeModal, reportFailure],
  );

  const handleShapeSizeConfirm = useCallback(
    (width: number, height: number) => {
      if (modal?.kind !== 'shapeSize') return;
      confirmShapeSize(width, height, modal.click);
      closeModal();
    },
    [modal, closeModal],
  );

  const handleMarqueeRegionConfirm = useCallback(
    (from: Point, to: Point) => {
      if (modal?.kind !== 'marqueeRegion') return;
      confirmMarqueeRegion(modal.click.shape, from, to);
      closeModal();
    },
    [modal, closeModal],
  );

  if (!modal) return null;

  switch (modal.kind) {
    case 'newDocument':
      return (
        <NewDocumentModal
          onCreateDocument={handleCreateDocument}
          onOpenFile={handleOpenFile}
          onPasteClipboard={handlePasteClipboard}
          onCancel={closeModal}
        />
      );
    case 'shapeSize':
      return <ShapeSizeModal onConfirm={handleShapeSizeConfirm} onCancel={closeModal} />;
    case 'marqueeRegion': {
      const { width, height } = useEditorStore.getState().document;
      const corners = defaultMarqueeCorners(modal.click.point, width, height);
      return (
        <MarqueeRegionModal
          shape={modal.click.shape}
          initialFrom={corners.from}
          initialTo={corners.to}
          onConfirm={handleMarqueeRegionConfirm}
          onCancel={closeModal}
        />
      );
    }
    case 'brush':
      return <BrushModal />;
    case 'strokePath':
      // StrokePathModal still reads modal.pathId directly from the store so
      // its own close path works without our handlers.
      return <StrokePathModal />;
    case 'guideColor':
      // Rendered separately in App.tsx — it needs canvas-container-relative
      // positioning, not the fixed overlay a ModalHost provides.
      return null;
    case 'adjustmentLayerInfo':
      return <AdjustmentLayerInfoModal onClose={closeModal} />;
    case 'loading':
      return <LoadingOverlay message={modal.message} detail={modal.detail} progress={modal.progress} />;
  }
}

function AdjustmentLayerInfoModal({ onClose }: { onClose: () => void }) {
  return (
    <div
      className={styles.overlay}
      role="dialog" aria-modal="true"
      aria-label="Adjustment layers"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className={styles.infoDialog}>
        <h2 className={styles.infoDialogHeading}>
          Group Adjustments
        </h2>
        <p className={styles.infoDialogBody}>
          Lopsy uses <strong>group adjustments</strong> instead of separate adjustment layers.
          Adjustments like Levels, Curves, Exposure, and Hue/Saturation live directly on
          the Project group and apply non-destructively to all layers within it.
        </p>
        <p className={styles.infoDialogBody}>
          The Group Adjustments panel is now open on the right. You can add, remove,
          reorder, and toggle adjustments from there.
        </p>
        <div className={styles.infoDialogActions}>
          <Button variant="primary" onClick={onClose}>
            Got it
          </Button>
        </div>
      </div>
    </div>
  );
}

export interface LoadingOverlayProps {
  readonly message: string;
  /** A line under the message: what to expect. */
  readonly detail?: string;
  /**
   * A bar under the message: how far, 0 to 1, or null for one that keeps
   * sliding (it moves on the compositor, so also while a decode blocks the
   * page). Absent: no bar.
   */
  readonly progress?: number | null;
}

export function LoadingOverlay({ message, detail, progress }: LoadingOverlayProps) {
  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label={message}>
      <div className={styles.loadingContent}>
        {message}
        {progress !== undefined && <ProgressBar className={styles.loadingBar} fraction={progress} label={message} />}
        {detail && <p className={styles.loadingDetail}>{detail}</p>}
      </div>
    </div>
  );
}
