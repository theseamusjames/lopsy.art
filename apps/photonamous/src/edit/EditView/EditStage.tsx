import { useMemo, useState } from 'react';
import { spotValues } from '@lopsy/photos-core/library/recipe';
import { ProgressBar } from '@lopsy/ui/ProgressBar';
import { CropTool } from '../CropTool/CropTool';
import { RangePicker } from '../RangePicker/RangePicker';
import { WhiteBalancePicker } from '../WhiteBalancePicker/WhiteBalancePicker';
import { AreaHandles } from '../AreaHandles/AreaHandles';
import { SpotHandles } from '../SpotHandles/SpotHandles';
import { isSplitDrawn } from '../compare-view';
import { LevelTool } from '../LevelTool/LevelTool';
import { PerspectiveGuides } from '../PerspectiveGuides/PerspectiveGuides';
import { SplitView } from '../SplitView/SplitView';
import { StraightenGrid } from '../StraightenGrid/StraightenGrid';
import { LoadStatus } from '../LoadStatus/LoadStatus';
import { isShapeComponent } from '../area-shape';
import { fringePick } from '../defringe-pick';
import { splitSidesText } from '../edit-keys';
import { changeLabel } from '../edit-controls';
import { GUIDES_LABEL, solveDrawnGuides, type DrawnGuide } from '../perspective-guides';
import { cropOf } from '../photo-tool';
import { useElementSize } from '../use-element-size';
import { useStable } from '../use-stable';
import { levelAngle } from '../../engine/crop';
import { framingAngle } from '../../engine/recipe-to-adjustments';
import { showToast } from '../../app/toasts';
import { EditProblem } from './announce';
import { useEditSession } from './edit-context';
import { PixelReadout } from './PixelReadout';
import { settledFrame } from './settled-frame';
import { stageBoxOf, useEngineView } from './stage-view';
import { useEditSizes } from './use-edit-sizes';
import { useMaskBrush, useMaskBrushSettings } from './use-mask-brush';
import { usePixelReadout } from './use-pixel-readout';
import { useSplitBefore } from './use-split-before';
import { useSpotSettings, useSpotTool } from './use-spot-tool';
import { useStageGestures } from './use-stage-gestures';
import { useTargetedAdjust } from './use-targeted-adjust';
import styles from './EditView.module.css';

/**
 * The photo and everything drawn over it: the canvas, the stored preview
 * while it loads, the tools on the photo (crop, level, guides, the
 * pickers, the masks' handles and brush, the spot fixes, the on-photo
 * adjustments), the split view, the readout and the badges, and what a
 * pointer, a wheel or a key does there. It follows the engine's view
 * itself, so a pan, a pinch or a split drag redraws the stage and nothing
 * else of the Edit view (review 5.6).
 */
export function EditStage() {
  const session = useEditSession();
  const { engine, status, isReady, canEdit, isBefore, saved, commit, draft, announcer, beginTask, snap, photoKey, hidden, masks, spots, targeted, refs } = session;
  const { announce } = announcer;
  const { setDraft, cancel: cancelDraft } = draft;
  const { asset, version, storedPreviewUrl, onClose, closeLabel } = session.props;
  const tool = session.tool.current;
  const cropDraft = cropOf(tool);
  const isCropping = cropDraft !== null;

  const view = useEngineView(engine);
  const stageSize = useElementSize(refs.stage);
  const boxOf = (size: { width: number; height: number } | null) => stageBoxOf(size, stageSize, view);
  useEditSizes(engine, view, isReady);

  // ---- masks ------------------------------------------------------------

  // The brushes' settings, read here for the rings on the photo and set in the panels.
  const brushSettings = useMaskBrushSettings(masks.brush);
  const spotSettings = useSpotSettings(spots.tool);

  // boxOf answers with a new object each call: kept while it says the same, so the handles are not redrawn for nothing.
  const areaBox = useStable(boxOf(masks.docSize));
  const selectedArea = masks.selected;
  const selectedComponent = masks.selectedComponent;
  const selectedShape = selectedComponent && isShapeComponent(selectedComponent) ? selectedComponent : undefined;
  const canPaint = masks.isPhotoFree && selectedComponent?.kind === 'brush';
  const maskBrush = useMaskBrush({
    stageRef: refs.stage,
    canvasRef: refs.canvas,
    target: canPaint && selectedArea && selectedComponent?.kind === 'brush' ? { areaId: selectedArea.id, component: selectedComponent, label: masks.labelOf(selectedArea.id) } : null,
    box: areaBox,
    docSize: masks.docSize,
    frame: masks.frame,
    onDraft: setDraft,
    onCommit: (changes, label) => {
      commit(changes, label);
      masks.flash();
    },
    onCancel: cancelDraft,
    brush: brushSettings,
  });

  // ---- spot fixes -------------------------------------------------------

  const spotBox = useStable(boxOf(spots.docSize));
  const spotGeometry = useMemo(() => (spotBox && spots.docSize ? { box: spotBox, doc: spots.docSize } : null), [spotBox, spots.docSize]);
  const spotTool = useSpotTool({
    stageRef: refs.stage,
    canvasRef: refs.canvas,
    engine,
    photoKey,
    isActive: spots.canPlace,
    recipe: saved,
    box: spotBox,
    docSize: spots.docSize,
    frame: spots.frame,
    onCommit: commit,
    onPlaced: spots.select,
    announce,
    tool: spotSettings,
  });

  // ---- adjusting on the photo --------------------------------------------

  const targetedDoc = targeted.section && canEdit ? snap.imageSize : null;
  const targetedOverlay = useTargetedAdjust({
    engine,
    photoKey,
    section: targeted.section,
    isAvailable: canEdit && !isBefore && !isCropping && targeted.section !== null && !hidden.sections.has(targeted.section),
    box: boxOf(targetedDoc),
    docSize: targetedDoc,
    field: targeted.hueField,
    onFieldChange: targeted.setHueField,
    saved,
    shown: session.engineRecipe,
    onDraft: (changes) => (changes ? setDraft(changes) : cancelDraft()),
    onCommit: commit,
    onClose: () => session.tool.close('targeted'),
    announce,
  });

  // ---- pixel readout and gestures ------------------------------------------

  const pixel = usePixelReadout((clientX, clientY) => {
    const stage = refs.stage.current;
    const size = engine?.imageSize() ?? null;
    const box = boxOf(size);
    if (!stage || !engine || !size || !box || !isReady) return Promise.resolve(null);
    const rect = stage.getBoundingClientRect();
    const scale = box.width / size.width;
    return engine.readoutAt((clientX - rect.left - box.left) / scale, (clientY - rect.top - box.top) / scale);
  }, photoKey);

  const gestures = useStageGestures({
    stageRef: refs.stage,
    canvasRef: refs.canvas,
    engine,
    isReady,
    brushes: [maskBrush.painting, spotTool.painting],
    hover: pixel,
  });

  // ---- pickers, Level and the guides ----------------------------------------

  const handleWhiteBalancePick = async (x: number, y: number) => {
    session.tool.close('pickWhiteBalance');
    const isCurrent = beginTask();
    const picked = await engine?.sampleWhiteBalance(x, y, 8);
    if (!picked || !isCurrent()) return;
    commit(
      {
        'whiteBalance.mode': 'custom',
        'whiteBalance.temperature': Math.round(picked.temperature),
        'whiteBalance.tint': Math.round(picked.tint),
      },
      'White balance: picked',
    );
    announce('White balance set from the picked spot.');
  };

  const handleFringePick = async (x: number, y: number) => {
    session.tool.close('pickFringe');
    const isCurrent = beginTask();
    // A fringe is a few pixels wide: read a small patch, so the colour beside it weighs little.
    const sample = await engine?.sampleMaskReference(x, y, 1);
    if (!sample || !isCurrent()) return;
    const pick = fringePick(saved, sample);
    if (pick.kind === 'refused') {
      showToast(pick.message);
      return;
    }
    commit(pick.changes, pick.label);
    announce(pick.message);
  };

  const handleLevelLine = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    session.tool.close('level');
    const delta = levelAngle(a, b);
    if (delta === 0) return;
    const angle = Math.round(Math.max(-45, Math.min(45, framingAngle(saved.framing) + delta)) * 100) / 100;
    const label = changeLabel('Straighten', 'framing.angle', angle);
    commit({ 'framing.angle': angle }, label);
    announce(label);
  };

  /** Apply in the guides tool: why nothing was applied, or null once it was (and the tool has closed). */
  const handleGuidesApply = async (guides: readonly DrawnGuide[]): Promise<string | null> => {
    if (!engine) return 'The photo is not ready.';
    const recipe = saved;
    const isCurrent = beginTask();
    const frame = await settledFrame(engine, recipe);
    // Another photo is on show (which closed the guides): the lines were drawn on the last one.
    if (!isCurrent()) return null;
    if (!frame) {
      const text = 'The picture is still catching up with the last change: try Apply again in a moment.';
      announce(text);
      return text;
    }
    const outcome = solveDrawnGuides(guides, frame, recipe);
    if (outcome.kind === 'refused') {
      announce(outcome.message);
      return outcome.message;
    }
    session.tool.close('guides');
    if (Object.keys(outcome.changes).length === 0) {
      announce('The lines are already upright and level as the picture is: nothing changed.');
      return null;
    }
    commit(outcome.changes, GUIDES_LABEL);
    announce(outcome.message);
    return null;
  };

  // ---- split before and after ------------------------------------------------

  const [splitAt, setSplitAt] = useState(0.5);
  // Before right of the divider: view state, as splitAt is, never part of the edit.
  const [isSplitSwapped, setIsSplitSwapped] = useState(false);
  const handleSplitSwap = () => {
    const next = !isSplitSwapped;
    setIsSplitSwapped(next);
    announce(splitSidesText(next));
  };
  // Split is on; under a peek at Before (held \) it is kept, before side and all, but not drawn.
  const isSplitOn = session.compare.view.mode === 'split' && isReady && !isCropping;
  const isSplitHidden = !isSplitDrawn(session.compare.view);
  const splitBox = isSplitOn ? boxOf(snap.imageSize) : null;
  // The box the split would have: its before side is rendered ahead at that size (#2031).
  const beforeBox = isReady && !isCropping ? (splitBox ?? boxOf(snap.imageSize)) : null;
  const pixelRatio = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
  const { src: beforeSrc, isReady: isBeforeReady } = useSplitBefore(
    engine ? session.renderer : null,
    asset,
    version,
    saved,
    beforeBox ? Math.max(beforeBox.width, beforeBox.height) * pixelRatio : 0,
    `${photoKey}:${status.kind}`,
    isSplitOn,
  );

  // ---- where each overlay is ---------------------------------------------------

  const isPickingWb = tool.kind === 'pickWhiteBalance';
  const isPickingFringe = tool.kind === 'pickFringe';
  const isGuiding = tool.kind === 'guides';
  const wbDocSize = isPickingWb && canEdit ? snap.imageSize : null;
  const wbPickBox = boxOf(wbDocSize);
  const fringeDocSize = isPickingFringe && canEdit ? snap.imageSize : null;
  const fringePickBox = boxOf(fringeDocSize);
  // The document's rectangle on the stage, as the split and the picker have it: it changes with the view, which a
  // straighten that resizes the crop changes too (a fit), never with a pointer move alone.
  const gridBox = session.grid.isShown ? boxOf(snap.imageSize) : null;
  // The guides are kept in document pixels and drawn where the document is now, so they stay on the photo through a zoom or a pan.
  const guidesDoc = isGuiding && canEdit ? snap.imageSize : null;
  const guidesBox = boxOf(guidesDoc);
  // Where the framed image is on the stage comes from the image loaded; the crop's pixels are the photo's own,
  // so they stay the same when the full size replaces the working image while Crop is open.
  const cropImageBox = isCropping ? boxOf(snap.fullImageSize) : null;
  const ownSize = isCropping ? snap.ownFramedSize : null;
  const cropBox = ownSize && cropImageBox ? { size: ownSize, box: cropImageBox } : null;

  const areaHandles =
    selectedArea && selectedShape && masks.frame && masks.docSize && areaBox ? (
      <AreaHandles
        key={`${selectedArea.id}:${selectedShape.id}`}
        component={selectedShape}
        frame={masks.frame}
        geometry={{ box: areaBox, doc: masks.docSize }}
        onDraft={(geometry) => masks.draftShape(selectedArea.id, selectedShape.id, geometry)}
        onCommit={(geometry, label) => masks.commitShape(selectedArea.id, selectedShape.id, geometry, label)}
        onCancel={cancelDraft}
      />
    ) : null;
  const spotHandles =
    spots.isOpen && canEdit && !isBefore && !hidden.isSpotsHidden && spots.frame && spotGeometry ? (
      <SpotHandles
        spots={spots.shown}
        selectedId={spots.selectedId}
        frame={spots.frame}
        geometry={spotGeometry}
        painted={spotTool.painted}
        onSelect={spots.select}
        onDraft={(id, spot) => setDraft(spotValues(id, spot))}
        onCommit={(id, spot, label) => commit(spotValues(id, spot), label)}
        onCancel={cancelDraft}
      />
    ) : null;

  const { isLoadingFull, isLoadingDetail, progress, photoLabel } = session.load;
  const isPreviewShown = storedPreviewUrl !== null && !isReady && status.kind !== 'error';
  return (
    <div
      ref={refs.stage}
      className={styles.stage}
      tabIndex={0}
      role="group"
      aria-label="Photo"
      aria-describedby={session.stageHintId}
      onKeyDown={gestures.onKeyDown}
      onPointerDown={gestures.onPointerDown}
      onPointerMove={gestures.onPointerMove}
      onPointerUp={gestures.onPointerUp}
      onPointerCancel={gestures.onPointerUp}
      onPointerLeave={pixel.onPointerLeave}
      data-brush={maskBrush.isActive || spotTool.isActive || undefined}
    >
      {/* Until this photo is ready the canvas may hold the last one's picture: it is not shown, nor anything over it but this photo's. */}
      <canvas
        key={session.canvasKey}
        ref={refs.canvas}
        className={`${styles.canvas} ${isReady ? '' : styles.canvasWaiting}`}
        role="img"
        aria-label={photoLabel}
        data-testid="edit-canvas"
        data-shown={isReady}
        data-before-ready={isBeforeReady}
      />
      {isPreviewShown && (
        // A new element for each photo's preview: one whose src changes goes on showing the last picture until the next has loaded.
        <img key={storedPreviewUrl} className={styles.storedPreview} src={storedPreviewUrl} alt="" data-testid="stored-preview" draggable={false} />
      )}
      {(isLoadingFull || isLoadingDetail || isPreviewShown) && (
        <div className={styles.loadingBadge} data-testid="loading-badge">
          {isLoadingFull || isLoadingDetail ? 'Loading full resolution…' : 'Loading…'}
          {(isLoadingFull || isLoadingDetail) && <ProgressBar className={styles.loadingBar} fraction={progress} label="Loading full resolution" data-testid="loading-progress" />}
        </div>
      )}
      {isPickingFringe && fringePickBox && fringeDocSize && (
        <RangePicker
          imageBox={fringePickBox}
          documentSize={fringeDocSize}
          hint="Click a coloured fringe · Esc to cancel"
          onPick={(p) => void handleFringePick(p.x, p.y)}
          onCancel={() => session.tool.close('pickFringe')}
        />
      )}
      {isPickingWb && wbPickBox && wbDocSize && (
        <WhiteBalancePicker imageBox={wbPickBox} documentSize={wbDocSize} onPick={(x, y) => void handleWhiteBalancePick(x, y)} onCancel={() => session.tool.close('pickWhiteBalance')} />
      )}
      {gridBox && <StraightenGrid left={gridBox.left} top={gridBox.top} width={gridBox.width} height={gridBox.height} />}
      {tool.kind === 'level' && canEdit && <LevelTool onLine={handleLevelLine} onCancel={() => session.tool.close('level')} />}
      {guidesBox && guidesDoc && (
        <PerspectiveGuides
          box={guidesBox}
          docSize={guidesDoc}
          geometryKey={JSON.stringify(saved.framing)}
          onApply={handleGuidesApply}
          onCancel={() => session.tool.close('guides')}
          returnFocusTo={refs.guidesButton}
          onBarRoom={session.setGuidesRoom}
        />
      )}
      {areaHandles}
      {spotHandles}
      {maskBrush.cursor}
      {spotTool.cursor}
      {masks.rangePicker.overlay(areaBox)}
      {targetedOverlay}
      {isReady && <PixelReadout store={pixel.store} photoKey={photoKey} />}
      {splitBox && <SplitView imageBox={splitBox} beforeSrc={beforeSrc} at={splitAt} onChange={setSplitAt} isSwapped={isSplitSwapped} onSwap={handleSplitSwap} isHidden={isSplitHidden} />}
      {cropDraft && cropBox && (
        <CropTool
          imageBox={cropBox.box}
          imageSize={cropBox.size}
          rect={cropDraft}
          onChange={session.crop.change}
          onDone={() => session.crop.finish(true)}
          onCancel={() => session.crop.finish(false)}
          onBarRoom={session.crop.setRoom}
        />
      )}
      {isBefore && isReady && <span className={styles.beforeBadge}>Before</span>}
      {!isBefore && isReady && hidden.titles.length > 0 && (
        <span className={styles.beforeBadge} data-testid="hidden-badge">
          {hidden.withoutLabel}
        </span>
      )}
      {!isPreviewShown && <LoadStatus status={status} onClose={onClose} closeLabel={closeLabel} />}
      <EditProblem problem={announcer.problem} onDismiss={announcer.dismissProblem} />
    </div>
  );
}

