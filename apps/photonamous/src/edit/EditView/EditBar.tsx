import { ArrowLeft, Check, ClipboardCopy, ClipboardPaste, Crop, Download, FlipHorizontal2, FlipVertical2, PanelLeftClose, PanelLeftOpen, Redo2, RotateCcwSquare, RotateCwSquare, Undo2 } from 'lucide-react';
import { DEFAULT_RECIPE } from '@lopsy/photos-core/library/recipe';
import { ClippingButtons } from '../ClippingButtons/ClippingButtons';
import { PrintPreview } from '../PrintPreview/PrintPreview';
import { changedValues, flipRecipe, rotateRecipe } from '../edit-controls';
import { describePrintProfileBytes } from '../../engine/print-profile';
import { framingFlipV } from '../../engine/recipe-to-adjustments';
import { useEditSession } from './edit-context';
import styles from './EditView.module.css';

const HAS_FLIP_V = 'flipV' in DEFAULT_RECIPE.framing;

/**
 * The Edit view's bar of tools along the top: the left column's switch at
 * the bar's left edge, over the column it folds, and Back beside it; the
 * file's name from the photo's left edge, following it as the column folds
 * (after Back, where the folded column leaves it no room); then in
 * groups the clipping warnings and print preview, the framing tools, undo
 * and redo, copy and paste edits, and Done or Export. A phone, which has
 * no left column, starts with Back. Alone on the page it is the page's
 * header; under the app's header it is a named section, so there is one
 * banner.
 */
export function EditBar() {
  const session = useEditSession();
  const { props, engine, isReady, canEdit, isBefore, isBusy, saved, commit, histogram, refs, left } = session;
  const { closeLabel, isUnderAppHeader, printProfiles, onCopyEdits, onPasteEdits, canPasteEdits, onDone, onExport, asset } = props;
  const isCropping = session.crop.rect !== null;
  const isFramingOff = !canEdit || isBefore || isCropping;
  const Bar = isUnderAppHeader ? 'section' : 'header';
  const hasLeftColumn = left.sections.length > 0 && !session.isMobile;
  const backButton = (
    <button
      type="button"
      className={styles.toolButton}
      aria-label={props.closeDescription}
      title={props.closeDescription ? `${props.closeDescription} (Esc)` : undefined}
      onClick={() => void session.close()}
      aria-disabled={isBusy || undefined}
    >
      <ArrowLeft size={16} aria-hidden />
      <span>{closeLabel}</span>
    </button>
  );
  return (
    <Bar className={styles.toolbar} aria-label={isUnderAppHeader ? 'Photo and tools' : undefined} data-left-column={hasLeftColumn ? (left.isOpen ? 'open' : 'folded') : undefined}>
      {hasLeftColumn && (
        <div className={styles.barLeft} data-testid="bar-left">
          <button
            type="button"
            className={styles.iconButton}
            aria-label={left.isOpen ? 'Hide the left column' : 'Show the left column'}
            title={left.isOpen ? 'Hide presets, versions and history' : 'Show presets, versions and history'}
            onClick={() => left.setIsOpen((v) => !v)}
          >
            {left.isOpen ? <PanelLeftClose size={16} aria-hidden /> : <PanelLeftOpen size={16} aria-hidden />}
          </button>
          {backButton}
        </div>
      )}
      {!hasLeftColumn && backButton}
      <h1 ref={refs.heading} className={styles.fileName} title={asset.fileName} tabIndex={-1}>
        {asset.fileName}
      </h1>
      {/* The tools, in groups with a line between them: clipping warnings, framing, undo and redo, then copy and paste edits. */}
      <ClippingButtons bins={histogram?.bins ?? null} isDisabled={!isReady} isHdr={(histogram?.hdrWhiteBin ?? null) !== null} />
      {printProfiles && (
        <PrintPreview
          shelf={printProfiles}
          describe={describePrintProfileBytes}
          isDisabled={!isReady}
          // The 8-bit fallback has no working space for the preview to run in.
          {...(canEdit && engine && !engine.canExportHdr() ? { unavailable: 'Preview a print needs graphics that draw in floating point, which this browser does not offer.' } : {})}
        />
      )}
      <span className={styles.toolDivider} aria-hidden data-testid="tool-divider" />
      <div className={styles.toolGroup}>
        <button
          type="button"
          className={styles.iconButton}
          aria-label="Rotate left"
          title="Rotate left"
          disabled={isFramingOff}
          onClick={() => commit(changedValues(saved, rotateRecipe(saved, false)), 'Rotate left')}
        >
          <RotateCcwSquare size={16} aria-hidden />
        </button>
        <button
          type="button"
          className={styles.iconButton}
          aria-label="Rotate right"
          title="Rotate right"
          disabled={isFramingOff}
          onClick={() => commit(changedValues(saved, rotateRecipe(saved, true)), 'Rotate right')}
        >
          <RotateCwSquare size={16} aria-hidden />
        </button>
        <button type="button" className={styles.iconButton} aria-label="Flip" title="Flip left to right" disabled={isFramingOff} onClick={() => commit(changedValues(saved, flipRecipe(saved)), 'Flip')}>
          <FlipHorizontal2 size={16} aria-hidden />
        </button>
        {HAS_FLIP_V && (
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Flip vertical"
            title="Flip top to bottom"
            disabled={isFramingOff}
            onClick={() => commit({ 'framing.flipV': !framingFlipV(saved.framing) }, 'Flip vertical')}
          >
            <FlipVertical2 size={16} aria-hidden />
          </button>
        )}
        <button
          ref={refs.cropButton}
          type="button"
          className={styles.iconButton}
          aria-label="Crop"
          title="Crop (R)"
          aria-pressed={isCropping}
          disabled={!canEdit || isBefore}
          onClick={() => (isCropping ? session.crop.finish(true) : session.crop.start())}
        >
          <Crop size={16} aria-hidden />
        </button>
      </div>
      <span className={styles.toolDivider} aria-hidden data-testid="tool-divider" />
      <div className={styles.toolGroup}>
        <button type="button" className={styles.iconButton} aria-label="Undo" title="Undo (⌘Z)" aria-keyshortcuts="Meta+Z Control+Z" onClick={session.undo}>
          <Undo2 size={16} aria-hidden />
        </button>
        <button type="button" className={styles.iconButton} aria-label="Redo" title="Redo (⇧⌘Z)" aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z" onClick={session.redo}>
          <Redo2 size={16} aria-hidden />
        </button>
      </div>
      {(onCopyEdits || onPasteEdits) && (
        <>
          <span className={styles.toolDivider} aria-hidden data-testid="tool-divider" />
          <div className={styles.toolGroup}>
            {onCopyEdits && (
              <button type="button" className={styles.iconButton} aria-label="Copy edits" title="Copy edits (⇧⌘C)" disabled={!isReady || isCropping} onClick={() => session.copyPaste('copyEdits')}>
                <ClipboardCopy size={16} aria-hidden />
              </button>
            )}
            {onPasteEdits && (
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Paste edits"
                title="Paste edits (⇧⌘V)"
                disabled={!canEdit || isCropping || !canPasteEdits}
                onClick={() => session.copyPaste('pasteEdits')}
              >
                <ClipboardPaste size={16} aria-hidden />
              </button>
            )}
          </div>
        </>
      )}
      {onDone && (
        <button type="button" className={styles.primaryButton} onClick={session.done} disabled={!isReady} aria-disabled={isBusy || undefined}>
          <Check size={16} aria-hidden />
          <span>Done</span>
        </button>
      )}
      {onExport && (
        <button type="button" className={styles.primaryButton} onClick={() => void session.exportJpeg()} disabled={!isReady} aria-disabled={isBusy || undefined}>
          <Download size={16} aria-hidden />
          <span>Export</span>
        </button>
      )}
    </Bar>
  );
}
