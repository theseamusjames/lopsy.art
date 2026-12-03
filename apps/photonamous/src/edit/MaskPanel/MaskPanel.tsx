import { useEffect, useRef, useState } from 'react';
import { Copy, Plus } from 'lucide-react';
import { MAX_AREAS, liveAreas, type Recipe } from '@lopsy/photos-core/library/recipe';
import { COMPONENT_NAMES, areaLabel } from '../area-edit';
import { areaEffectResetChanges, areaExtras } from '../edit-controls';
import { isMobileNow, useIsMobile } from '../../app/mobile';
import { KINDS, KIND_DETAILS, KIND_ICONS } from './mask-kinds';
import type { BrushEditing, ComponentEditing, FocusTarget, MaskActions, MaskEdits, RangeEditing, ShapeEditing } from './mask-panel-types';
import { MaskSection } from './MaskSection';
import { MenuButton, type MenuChoice } from './MenuButton';
import styles from './MaskPanel.module.css';

export type { BrushEditing, ComponentEditing, MaskActions, MaskEdits, RangeEditing, ShapeEditing } from './mask-panel-types';

export interface MaskPanelProps {
  /** The recipe the sliders show, a drag in progress included. */
  readonly recipe: Recipe;
  /** The open mask, whose handles are on the photo; null when every one is folded. */
  readonly selectedId: string | null;
  readonly isDisabled: boolean;
  /** The masks whose eye is off: the photo is shown without them. */
  readonly hiddenIds: ReadonlySet<string>;
  /** The eyes can't be pressed now (the photo is loading, or Before is on). */
  readonly isHideDisabled: boolean;
  readonly masks: MaskActions;
  readonly edits: MaskEdits;
  readonly components: ComponentEditing;
  readonly shape: ShapeEditing;
  readonly brush: BrushEditing;
  readonly range: RangeEditing;
}

type Kept = Readonly<Record<string, ReadonlySet<string>>>;

const NONE: ReadonlySet<string> = new Set();

/** `kept` with every further adjustment a mask of `recipe` is using: one that shows stays while it is taken back to neutral, and after an undo that does so. */
function withFound(kept: Kept, recipe: Recipe): Kept {
  let next = kept;
  for (const area of Object.values(recipe.areas ?? {})) {
    const has = kept[area.id];
    const found = areaExtras(area.id, '')
      .filter((extra) => !has?.has(extra.key) && Object.keys(areaEffectResetChanges(recipe, extra.paths)).length > 0)
      .map((extra) => extra.key);
    if (found.length === 0) continue;
    if (next === kept) next = { ...kept };
    (next as Record<string, ReadonlySet<string>>)[area.id] = new Set([...(has ?? []), ...found]);
  }
  return next;
}

/**
 * The Mask panel (spec 5.4; a mask is an area in the recipe and the
 * engine). Each mask is a section (MaskSection), as the Edit panel's are:
 * its name, a pencil to rename it, Delete and its eye, folded until it is
 * opened. The open one is the selected one, whose handles are on the
 * photo; one is open at a time. Inside: its kinds and Invert; the list of
 * its components (ComponentList: each selects itself, says how it combines
 * with those above it, and has Remove) and Add to mask; then the selected
 * component's controls (ComponentControls): for a gradient or an ellipse
 * the shape sliders under a closed Position (the keyboard's way to do what
 * dragging the handles does: WCAG 2.1.1, 2.5.7); for a brush its tool
 * (Size, Feather, Flow, Erase and Follow edges, kept on the device, not in
 * the edit; each stroke carries them) and Clear strokes, since painting is
 * for the pointer and the keyboard takes strokes away with Undo, Clear
 * strokes or Remove; for a brightness or colour range, Pick from photo (a
 * click on the photo sets the range) and the range's sliders, the
 * keyboard's way to the same. Then Amount and the mask's own Exposure,
 * Contrast, Highlights, Shadows, Temperature, Tint and Saturation, and at
 * the bottom Add adjustment, as Lopsy's adjustments have: it gives the mask
 * a further adjustment of its own (MaskAdjustments), any of the Edit
 * panel's other sections (`areaExtras`), drawn as the mask's layer over the
 * photo's edits, and each has a button that takes it off again. One the
 * mask is using shows when the panel opens. The bar at the panel's foot
 * stays in place: New mask, Duplicate. With no mask yet, the middle of the
 * panel has one button, Add a mask. The open mask shows in red for a moment
 * when it is opened or its eye is turned back on; O keeps it shown.
 */
export function MaskPanel({ recipe, selectedId, isDisabled, hiddenIds, isHideDisabled, masks, edits, components, shape, brush, range }: MaskPanelProps) {
  const isMobile = useIsMobile();
  const areas = liveAreas(recipe);
  const [focusAfter, setFocusAfter] = useState<FocusTarget | null>(null);
  // Folded until asked for; on a phone what folds starts open.
  const [isPositionOpen, setIsPositionOpen] = useState(() => isMobileNow());
  // The further adjustments each mask shows, once shown: added here, or found doing something. Found again whenever the masks change.
  const [kept, setKept] = useState<Kept>(() => withFound({}, recipe));
  const [keptAreas, setKeptAreas] = useState(recipe.areas);
  if (keptAreas !== recipe.areas) {
    setKeptAreas(recipe.areas);
    setKept((prev) => withFound(prev, recipe));
  }
  const panelRef = useRef<HTMLElement>(null);
  const isFull = areas.length >= MAX_AREAS;
  const selectedIndex = areas.findIndex((a) => a.id === selectedId);
  const selected = areas[selectedIndex];

  useEffect(() => {
    if (!focusAfter) return;
    const panel = panelRef.current;
    // An area's ID is letters, digits, _ and - (recipe.ts), so it goes in a quoted selector as it is.
    const section = 'id' in focusAfter ? panel?.querySelector<HTMLElement>(`[data-mask="${focusAfter.id}"]`) : null;
    const target =
      focusAfter.kind === 'new'
        ? panel?.querySelector<HTMLElement>('[data-area-add]')
        : focusAfter.kind === 'area'
          ? section?.querySelector<HTMLElement>('[data-area-id]')
          : focusAfter.kind === 'component'
            ? section?.querySelector<HTMLElement>(focusAfter.componentId === null ? '[data-add-component]' : `[data-component="${focusAfter.componentId}"] [aria-pressed]`)
            : focusAfter.kind === 'extra'
              ? section?.querySelector<HTMLElement>(`[data-extra="${focusAfter.key}"] :is([role="tab"][aria-selected="true"], input[type="range"])`)
              : section?.querySelector<HTMLElement>('[data-add-adjustment]');
    target?.focus();
    setFocusAfter(null);
  }, [focusAfter]);

  const handleDelete = (index: number) => {
    const area = areas[index];
    if (!area) return;
    const neighbour = areas[index + 1] ?? areas[index - 1];
    masks.onDelete(area.id);
    setFocusAfter(neighbour ? { kind: 'area', id: neighbour.id } : { kind: 'new' });
  };

  const keep = (areaId: string, key: string, isKept: boolean) =>
    setKept((prev) => {
      const next = new Set(prev[areaId] ?? []);
      if (isKept) next.add(key);
      else next.delete(key);
      return { ...prev, [areaId]: next };
    });

  const kinds: readonly MenuChoice[] = KINDS.map((kind) => {
    const { detail, shortcut } = KIND_DETAILS[kind];
    return { key: kind, label: COMPONENT_NAMES[kind], detail: shortcut ? `${detail} (${shortcut})` : detail, icon: KIND_ICONS[kind](16), onSelect: () => masks.onAdd(kind) };
  });

  return (
    <section ref={panelRef} className={styles.panel} aria-label="Mask">
      <div className={styles.masks} data-empty={areas.length === 0 ? true : undefined}>
        {areas.length === 0 && (
          <MenuButton label="New mask" className={styles.addMask} isDisabled={isDisabled} buttonData={{ 'data-area-add': '' }} choices={kinds}>
            <Plus size={14} aria-hidden />
            <span>Add a mask</span>
          </MenuButton>
        )}
        {areas.map((area, index) => (
          <MaskSection
            key={area.id}
            area={area}
            index={index}
            recipe={recipe}
            isOpen={area.id === selectedId}
            isHidden={hiddenIds.has(area.id)}
            isDisabled={isDisabled}
            isHideDisabled={isHideDisabled}
            isTouch={isMobile}
            kept={kept[area.id] ?? NONE}
            onKeep={(key, isKept) => keep(area.id, key, isKept)}
            isPositionOpen={isPositionOpen}
            onPositionToggle={() => setIsPositionOpen((v) => !v)}
            onFocusAfter={setFocusAfter}
            onDelete={() => handleDelete(index)}
            masks={masks}
            edits={edits}
            components={components}
            shape={shape}
            brush={brush}
            range={range}
          />
        ))}
      </div>
      <div className={styles.foot} role="group" aria-label="Masks">
        <MenuButton
          label="New mask"
          ariaLabel="New mask"
          title={isFull ? `A photo holds ${MAX_AREAS} masks` : 'New mask'}
          className={styles.footButton}
          isDisabled={isDisabled || isFull}
          buttonData={{ 'data-area-add': '' }}
          choices={kinds}
        >
          <Plus size={16} aria-hidden />
        </MenuButton>
        <button
          type="button"
          className={styles.footButton}
          aria-label="Duplicate mask"
          title={selected ? `Duplicate ${areaLabel(selected, selectedIndex)}` : 'Duplicate mask: open one first'}
          disabled={isDisabled || !selected || isFull}
          onClick={() => {
            if (selected) masks.onDuplicate(selected.id);
          }}
        >
          <Copy size={16} aria-hidden />
        </button>
      </div>
    </section>
  );
}
