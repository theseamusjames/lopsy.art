import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import type { Area, Recipe } from '@lopsy/photos-core/library/recipe';
import { AREA_SLIDERS, areaLabel, isAreaInUse, maskKindLabel, selectedComponentOf } from '../area-edit';
import { areaEffectResetChanges, areaExtras } from '../edit-controls';
import { EditSection } from '../EditSection/EditSection';
import { ComponentControls } from './ComponentControls';
import { ComponentList } from './ComponentList';
import { MaskExtra, MaskSlider } from './MaskAdjustments';
import type { BrushEditing, ComponentEditing, FocusTarget, MaskActions, MaskEdits, RangeEditing, ShapeEditing } from './mask-panel-types';
import { MenuButton } from './MenuButton';
import styles from './MaskPanel.module.css';

export interface MaskSectionProps {
  readonly area: Area;
  readonly index: number;
  readonly recipe: Recipe;
  readonly isOpen: boolean;
  readonly isHidden: boolean;
  readonly isDisabled: boolean;
  readonly isHideDisabled: boolean;
  readonly isTouch: boolean;
  /** The further adjustments shown though at neutral: added here, or found doing something. */
  readonly kept: ReadonlySet<string>;
  readonly onKeep: (key: string, isKept: boolean) => void;
  readonly isPositionOpen: boolean;
  readonly onPositionToggle: () => void;
  readonly onFocusAfter: (target: FocusTarget) => void;
  /** Delete: the panel deletes it and moves focus to a neighbour. */
  readonly onDelete: () => void;
  readonly masks: MaskActions;
  readonly edits: MaskEdits;
  readonly components: ComponentEditing;
  readonly shape: ShapeEditing;
  readonly brush: BrushEditing;
  readonly range: RangeEditing;
}

/** One mask: its heading (name, rename, Delete, eye), and, only while it is the open one, what it is made of and its adjustments. */
export function MaskSection(props: MaskSectionProps) {
  const { area, index, isOpen, isHidden, isDisabled, isHideDisabled, masks, onFocusAfter, onDelete } = props;
  const [renaming, setRenaming] = useState<string | null>(null);
  const label = areaLabel(area, index);
  const isOff = isDisabled || isHidden;

  const finishRename = (name: string | null) => {
    if (name !== null) masks.onRename(area.id, name.trim());
    setRenaming(null);
    onFocusAfter({ kind: 'area', id: area.id });
  };

  return (
    <div data-mask={area.id}>
      <EditSection
        title={label}
        isOpen={isOpen}
        onToggle={() => masks.onSelect(isOpen ? null : area.id)}
        isChanged={isAreaInUse(area)}
        toggleData={{ 'data-area-id': area.id }}
        titleAction={
          <button type="button" className={styles.icon} aria-label={`Rename ${label}`} title="Rename" disabled={isDisabled} onClick={() => setRenaming(area.name)}>
            <Pencil size={13} aria-hidden />
          </button>
        }
        titleEditor={
          renaming !== null ? (
            <form
              className={styles.rename}
              onSubmit={(e) => {
                e.preventDefault();
                finishRename(renaming);
              }}
            >
              <input
                className={styles.input}
                aria-label="Mask name"
                value={renaming}
                placeholder={label}
                autoFocus
                maxLength={60}
                onChange={(e) => setRenaming(e.currentTarget.value)}
                onBlur={() => setRenaming(null)}
                onKeyDown={(e) => {
                  if (e.key !== 'Escape') return;
                  e.preventDefault();
                  finishRename(null);
                }}
              />
            </form>
          ) : undefined
        }
        actions={
          <button type="button" className={styles.icon} aria-label={`Delete ${label}`} title="Delete" disabled={isDisabled} onClick={onDelete}>
            <Trash2 size={14} aria-hidden />
          </button>
        }
        hide={{ isHidden, isDisabled: isHideDisabled, onToggle: () => masks.onToggleHidden(area.id) }}
      >
        {/* A folded mask's body is not built: the open one's alone is, on every change. */}
        {isOpen && <MaskBody {...props} label={label} isOff={isOff} />}
      </EditSection>
    </div>
  );
}

function MaskBody({
  area,
  label,
  recipe,
  isOff,
  isDisabled,
  isTouch,
  kept,
  onKeep,
  isPositionOpen,
  onPositionToggle,
  onFocusAfter,
  masks,
  edits,
  components,
  shape,
  brush,
  range,
}: MaskSectionProps & { readonly label: string; readonly isOff: boolean }) {
  const all = areaExtras(area.id, label);
  const extras = all.filter((extra) => kept.has(extra.key) || Object.keys(areaEffectResetChanges(recipe, extra.paths)).length > 0);
  const waiting = all.filter((extra) => !extras.includes(extra));
  const component = selectedComponentOf(area, components.selectedId);
  return (
    <>
      <div className={styles.kindRow}>
        <span className={styles.kind}>{maskKindLabel(area)}</span>
        <button
          type="button"
          className={styles.button}
          aria-label={`Invert ${label}`}
          aria-pressed={area.invert}
          title="Adjust the rest of the photo instead"
          disabled={isOff}
          onClick={() => masks.onInvert(area.id, !area.invert)}
        >
          Invert
        </button>
      </div>
      <ComponentList area={area} label={label} recipe={recipe} selected={component} isDisabled={isDisabled} isOff={isOff} components={components} onFocusAfter={onFocusAfter} />
      {component && (
        <ComponentControls
          area={area}
          label={label}
          component={component}
          recipe={recipe}
          isOff={isOff}
          isTouch={isTouch}
          isPositionOpen={isPositionOpen}
          onPositionToggle={onPositionToggle}
          edits={edits}
          shape={shape}
          brush={brush}
          range={range}
        />
      )}
      <div className={styles.controls} aria-label={`${label} adjustments`} role="group">
        <MaskSlider control={{ path: `areas.${area.id}.amount`, label: 'Amount', historyLabel: `${label} amount` }} recipe={recipe} isOff={isOff} edits={edits} />
        {AREA_SLIDERS.map((s) => (
          <MaskSlider
            key={s.key}
            control={{ path: `areas.${area.id}.adjustments.${s.key}`, label: s.label, historyLabel: `${label} ${s.label.toLowerCase()}` }}
            recipe={recipe}
            isOff={isOff}
            edits={edits}
          />
        ))}
      </div>
      {extras.map((extra) => (
        <MaskExtra
          key={extra.key}
          area={area}
          label={label}
          extra={extra}
          recipe={recipe}
          isOff={isOff}
          edits={edits}
          onRemove={() => {
            onKeep(extra.key, false);
            onFocusAfter({ kind: 'addAdjustment', id: area.id });
          }}
        />
      ))}
      {waiting.length > 0 && (
        <div className={styles.addRow}>
          <MenuButton
            label="Adjustments"
            className={styles.addAdjustment}
            isDisabled={isOff}
            buttonData={{ 'data-add-adjustment': '' }}
            choices={waiting.map((extra) => ({
              key: extra.key,
              label: extra.label,
              onSelect: () => {
                onKeep(extra.key, true);
                onFocusAfter({ kind: 'extra', id: area.id, key: extra.key });
              },
            }))}
          >
            <Plus size={12} aria-hidden />
            <span>Add adjustment</span>
          </MenuButton>
        </div>
      )}
    </>
  );
}
