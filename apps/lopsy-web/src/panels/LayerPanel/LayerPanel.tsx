import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Copy, Folder, FolderPlus, Plus, RectangleCircle, Trash2, Type } from 'lucide-react';
import { IconButton } from '@lopsy/ui/IconButton';
import { useEditorStore } from '../../app/editor-store';
import { useUIStore } from '../../app/ui-store';
import { selectLayerAlpha, convertMaskToMarquee } from './layer-selection';
import { selectionCombineMode } from '../../selection/selection';
import { hasCombinableSelection } from '../../app/interactions/selection-handlers';
import { buildFlatDisplayList } from '../../layers/group-utils';
import { useLayerDnd } from './useLayerDnd';
import { removeMaskAndLeaveEdit } from './mask-actions';
import { invokeFromUi } from '../../commands/invoke-from-ui';
import { activateLayerFromPanel, selectLayerFromPanel } from '../../app/interactions/layer-activation';
import { LayerRow } from './LayerRow';
import { LayerContextMenu } from './LayerContextMenu';
import { isPhotosEnabled } from '../../io/photos-handoff/photos-url';
import { gradeLayerInPhotos } from '../../io/photos-handoff/grade-layer';
import { canGradeLayer } from '../../io/photos-handoff/grade-checks';
import { useState } from 'react';
import styles from './LayerPanel.module.css';

export function LayerPanel() {
  const layers = useEditorStore((s) => s.document.layers);
  const activeLayerId = useEditorStore((s) => s.document.activeLayerId);
  const selectedLayerIds = useEditorStore((s) => s.document.selectedLayerIds);
  const onToggleVisibility = useEditorStore((s) => s.toggleLayerVisibility);
  const onDropLayer = useEditorStore((s) => s.dropLayer);
  const onUpdateOpacity = useEditorStore((s) => s.updateLayerOpacity);
  const toggleLayerLock = useEditorStore((s) => s.toggleLayerLock);
  const renameLayer = useEditorStore((s) => s.renameLayer);
  const toggleGroupCollapsed = useEditorStore((s) => s.toggleGroupCollapsed);
  const setLayerColorTag = useEditorStore((s) => s.setLayerColorTag);
  const rootGroupId = useEditorStore((s) => s.document.rootGroupId);
  const layerOrder = useEditorStore((s) => s.document.layerOrder);
  const maskEditMode = useUIStore((s) => s.maskMode === 'layerMask');
  const setMaskEditMode = useUIStore((s) => s.setMaskEditMode);
  const showEffectsDrawer = useUIStore((s) => s.showEffectsDrawer);
  const setShowEffectsDrawer = useUIStore((s) => s.setShowEffectsDrawer);
  const toggleLayerSelection = useEditorStore((s) => s.toggleLayerSelection);
  const selectLayerRange = useEditorStore((s) => s.selectLayerRange);
  const setLayerSelection = useEditorStore((s) => s.setLayerSelection);
  const removeSelectedLayers = useEditorStore((s) => s.removeSelectedLayers);
  const panelRef = useRef<HTMLDivElement>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; layerId: string } | null>(null);

  const displayList = useMemo(
    () => buildFlatDisplayList(layers, layerOrder),
    [layers, layerOrder],
  );

  const {
    dragIndex, dropGap, dropDepth, dropIntoGroup,
    editingOpacityId, setEditingOpacityId,
    listRef, handleGripDown,
  } = useLayerDnd({ displayList, layers, layerOrder, onDropLayer });

  const isRootGroup = useCallback((layerId: string) => layerId === rootGroupId, [rootGroupId]);

  const handleThumbnailCmdClick = useCallback((e: React.MouseEvent, layerId: string) => {
    if (!(e.metaKey || e.ctrlKey)) return;
    e.stopPropagation();
    // Shift adds and Alt subtracts, as with the selection tools (#1251).
    void selectLayerAlpha(layerId, { combine: selectionCombineMode(e, hasCombinableSelection()) });
  }, []);

  const handleConvertMaskToMarquee = useCallback((layerId: string) => {
    convertMaskToMarquee(layerId);
  }, []);

  const handleLayerClick = useCallback((e: React.MouseEvent, layerId: string) => {
    if (e.metaKey || e.ctrlKey) {
      e.preventDefault();
      toggleLayerSelection(layerId);
    } else if (e.shiftKey && activeLayerId) {
      e.preventDefault();
      selectLayerRange(activeLayerId, layerId);
    } else {
      activateLayerFromPanel(layerId);
    }
  }, [toggleLayerSelection, selectLayerRange, activeLayerId]);

  const handleContextMenu = useCallback((e: React.MouseEvent, layerId: string) => {
    if (isRootGroup(layerId)) return;
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({ x: e.clientX, y: e.clientY, layerId });
  }, [isRootGroup]);

  const closeContextMenu = useCallback(() => {
    setContextMenu(null);
  }, []);

  const handleToggleEffectsDrawer = useCallback((layerId: string) => {
    if (showEffectsDrawer && layerId === activeLayerId) {
      setShowEffectsDrawer(false);
    } else {
      selectLayerFromPanel(layerId);
      setShowEffectsDrawer(true);
    }
  }, [showEffectsDrawer, activeLayerId, setShowEffectsDrawer]);

  const handleRemoveMask = useCallback((layerId: string) => {
    removeMaskAndLeaveEdit(layerId);
  }, []);

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (document.activeElement && document.activeElement !== document.body) {
        const target = document.activeElement as HTMLElement;
        if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key === 'a') {
        // Only while the panel has focus. Nothing is focused while drawing
        // (focus sits on document.body), and there ⌘A is the canvas's
        // Select All alone: selecting every layer too made the next Move
        // drag Background along with the active layer.
        if (!panel.contains(document.activeElement)) return;
        // Live text editing owns ⌘A even if a panel control kept focus (#844).
        if (useUIStore.getState().textEditing) return;
        e.preventDefault();
        const allIds = displayList
          .map((entry) => entry.layer.id)
          .filter((id) => id !== rootGroupId);
        setLayerSelection(allIds);
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (!panel.matches(':focus-within') && !panel.contains(document.activeElement)) return;
        if (document.activeElement?.tagName === 'INPUT') return;
        e.preventDefault();
        removeSelectedLayers();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [displayList, rootGroupId, setLayerSelection, removeSelectedLayers]);

  useEffect(() => {
    if (!contextMenu) return;
    const onMouseDown = () => closeContextMenu();
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') closeContextMenu(); };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [contextMenu, closeContextMenu]);

  return (
    <>
    <div className={styles.panel} ref={panelRef}>
      <div
        ref={listRef}
        className={styles.list}
        data-testid="layer-list"
      >
        {displayList.map(({ layer, depth }, ri) => (
          <LayerRow
            key={layer.id}
            layerId={layer.id}
            depth={depth}
            rowIndex={ri}
            isActive={layer.id === activeLayerId}
            isSelected={layer.id !== activeLayerId && selectedLayerIds.includes(layer.id)}
            isRootGroup={isRootGroup(layer.id)}
            isDragging={dragIndex === ri}
            isDropTarget={dropGap !== null && dropGap === ri}
            isDropTargetEnd={dropGap !== null && dropGap === displayList.length && ri === displayList.length - 1}
            dropDepth={dropDepth}
            isDropIntoGroup={dropIntoGroup === layer.id}
            isEditingOpacity={editingOpacityId === layer.id}
            isMaskEditActive={maskEditMode && layer.id === activeLayerId}
            showEffectsDrawer={showEffectsDrawer}
            onClick={handleLayerClick}
            onContextMenu={handleContextMenu}
            onGripDown={handleGripDown}
            onToggleVisibility={onToggleVisibility}
            onToggleGroupCollapsed={toggleGroupCollapsed}
            onThumbnailCmdClick={handleThumbnailCmdClick}
            onSetMaskEditMode={setMaskEditMode}
            onToggleLock={toggleLayerLock}
            onRename={renameLayer}
            onUpdateOpacity={onUpdateOpacity}
            onSetEditingOpacity={setEditingOpacityId}
            onRemoveMask={handleRemoveMask}
            onConvertMaskToMarquee={handleConvertMaskToMarquee}
            onToggleEffectsDrawer={handleToggleEffectsDrawer}
          />
        ))}
      </div>
      <div className={styles.toolbar} role="toolbar" aria-label="Layer actions">
        <IconButton size={28} icon={<Plus size={16} />} label="Add Layer" onClick={() => invokeFromUi('layer.add')} />
        <IconButton size={28} icon={<FolderPlus size={16} />} label="New Group" onClick={() => invokeFromUi('layer.add-group')} />
        {selectedLayerIds.filter((id) => id !== rootGroupId).length >= 2 && (
          <IconButton size={28} icon={<Folder size={16} />} label="Group Layers" onClick={() => invokeFromUi('layer.group')} />
        )}
        <IconButton
          size={28}
          icon={<Copy size={16} />}
          label="Duplicate Layer"
          onClick={() => { if (activeLayerId && !isRootGroup(activeLayerId)) invokeFromUi('layer.duplicate'); }}
          disabled={!activeLayerId || isRootGroup(activeLayerId ?? '')}
        />
        {activeLayerId && (() => {
          const activeLayer = layers.find((l) => l.id === activeLayerId);
          if (!activeLayer || activeLayer.mask) return null;
          return <IconButton size={28} icon={<RectangleCircle size={16} />} label="Add Mask" onClick={() => invokeFromUi('mask.add')} />;
        })()}
        {activeLayerId && (() => {
          const activeLayer = layers.find((l) => l.id === activeLayerId);
          if (!activeLayer || activeLayer.type !== 'text') return null;
          return <IconButton size={28} icon={<Type size={16} />} label="Rasterize Layer" onClick={() => invokeFromUi('layer.rasterize')} />;
        })()}
        <div className={styles.toolbarSpacer} />
        <IconButton
          size={28}
          icon={<Trash2 size={16} />}
          label="Delete Layer"
          onClick={() => {
            const deletable = selectedLayerIds.filter((id) => !isRootGroup(id));
            if (deletable.length > 0) invokeFromUi('layer.remove-selected');
          }}
          disabled={layers.length <= 1 || selectedLayerIds.filter((id) => !isRootGroup(id)).length === 0}
        />
      </div>
    </div>
    {contextMenu && (
      <LayerContextMenu
        x={contextMenu.x}
        y={contextMenu.y}
        currentTag={layers.find((l) => l.id === contextMenu.layerId)?.colorTag ?? null}
        onSetColorTag={(tag) => {
          setLayerColorTag(contextMenu.layerId, tag);
          closeContextMenu();
        }}
        {...(isPhotosEnabled() && canGradeLayer(layers.find((l) => l.id === contextMenu.layerId))
          ? {
              onGradeInPhotos: () => {
                const layerId = contextMenu.layerId;
                closeContextMenu();
                void gradeLayerInPhotos(layerId);
              },
            }
          : {})}
        onClose={closeContextMenu}
      />
    )}
    </>
  );
}
