import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Brush, ChevronDown, ChevronRight, Circle, Copy, Palette, Pencil, Pipette, Plus, Rows2, SunMedium, Trash2, X } from 'lucide-react';
import { useMenuKeys } from '@lopsy/ui/a11y/use-menu-keys';
import { Menu, MenuItem } from '@lopsy/ui/Menu';
import {
  MAX_AREAS,
  MAX_BRUSHES,
  MAX_COMPONENTS,
  clearStrokesValues,
  componentPath,
  liveAreas,
  removeComponent,
  type Area,
  type AreaKind,
  type BrightnessRange,
  type ColorRange,
  type ComponentKind,
  type LinearGeometry,
  type MaskComponent,
  type MaskOp,
  type RadialGeometry,
  type Recipe,
} from '@lopsy/photos-core/library/recipe';
import type { Json } from '@lopsy/photos-core/library/types';
import type { AreaFrame } from '../../engine/areas';
import {
  AREA_SLIDERS,
  COMPONENT_NAMES,
  OP_LABELS,
  areaLabel,
  componentNames,
  isAreaInUse,
  maskKindLabel,
  neighbourComponent,
  opStepLabel,
  removeComponentLabel,
  selectedComponentOf,
} from '../area-edit';
import { formatShape, isShapeComponent, parseShape, shapeControls, shapeValue, withShapeValue, type AreaShapeControl, type DocSize, type ShapeComponent, type ShapeUnit } from '../area-shape';
import { areaEffectResetChanges, areaExtras, defaultAt, numberAt, rangeOf, type AreaExtraDef, type ControlDef } from '../edit-controls';
import { CurvesControls } from '../CurvesControls/CurvesControls';
import { ColorCurvesControls } from '../ColorCurvesControls/ColorCurvesControls';
import { EditSection } from '../EditSection/EditSection';
import { EditSlider, type SliderReadout } from '../EditSlider/EditSlider';
import { TabbedControls } from '../TabbedControls/TabbedControls';
import { placeMenu, type MenuPlace } from './menu-place';
import {
  BRIGHTNESS_CONTROLS,
  COLOR_CONTROLS,
  brightnessDefault,
  brightnessStepLabel,
  colorDefault,
  colorStepLabel,
  rangeValue,
  swatchCss,
  withBrightnessValue,
  withColorValue,
  type RangeComponent,
} from '../range-edit';
import { DEFAULT_STROKE_SETTINGS, STROKE_FEATHER, STROKE_FLOW, STROKE_SIZE, type StrokeRange, type StrokeSettings } from '../strokes/stroke-capture';
import { isMobileNow, useIsMobile } from '../../app/mobile';
import styles from './MaskPanel.module.css';

export interface MaskPanelProps {
  /** The recipe the sliders show, a drag in progress included. */
  readonly recipe: Recipe;
  /** The open mask, whose handles are on the photo; null when every one is folded. */
  readonly selectedId: string | null;
  readonly isDisabled: boolean;
  readonly onAdd: (kind: AreaKind) => void;
  readonly onDuplicate: (areaId: string) => void;
  readonly onSelect: (areaId: string | null) => void;
  readonly onRename: (areaId: string, name: string) => void;
  readonly onInvert: (areaId: string, isInverted: boolean) => void;
  readonly onDelete: (areaId: string) => void;
  readonly onChange: (control: ControlDef, value: number) => void;
  readonly onCommit: (control: ControlDef, value: number) => void;
  /** Values by path while something is dragged that is not one slider: a colour field, a curve's point. */
  readonly onDraftChanges: (changes: Record<string, Json>) => void;
  /** Values by path as one step: those let go, or a further adjustment taken off the mask. */
  readonly onCommitChanges: (changes: Record<string, Json>, label: string) => void;
  /** The masks whose eye is off: the photo is shown without them. */
  readonly hiddenIds: ReadonlySet<string>;
  readonly onToggleHidden: (areaId: string) => void;
  /** The eyes can't be pressed now (the photo is loading, or Before is on). */
  readonly isHideDisabled: boolean;
  /** Where the photo is, for the open mask's shape sliders; they show once it is known. */
  readonly shapeFrame?: { readonly frame: AreaFrame; readonly doc: DocSize } | null;
  /** While a shape slider of component `componentId` of the mask moves. */
  readonly onShapeChange?: (areaId: string, componentId: string, geometry: LinearGeometry | RadialGeometry) => void;
  /** Once, when it is let go. */
  readonly onShapeCommit?: (areaId: string, componentId: string, geometry: LinearGeometry | RadialGeometry, label: string) => void;
  /** The open mask's component whose tool is on the photo; null (or one it no longer has) is its last. */
  readonly selectedComponentId?: string | null;
  /** The brush's Size, Feather, Flow, Erase and Follow edges: the tool's, not the edit's (each stroke keeps what it was painted with). */
  readonly brushSettings?: StrokeSettings;
  /** A brush setting changed; `isSliding` while Size or Feather is dragged. */
  readonly onBrushSettingsChange?: (settings: StrokeSettings, isSliding: boolean) => void;
  /** Whether the selected range's picker is on: a click on the photo sets the range. */
  readonly isPickingRange?: boolean;
  readonly onPickRange?: (isOn: boolean) => void;
  /** While a range slider of component `componentId` of the mask moves: the whole range. */
  readonly onRangeChange?: (areaId: string, componentId: string, range: BrightnessRange | ColorRange) => void;
  /** Once, when it is let go. */
  readonly onRangeCommit?: (areaId: string, componentId: string, range: BrightnessRange | ColorRange, label: string) => void;
  /** A component of the open mask chosen in its list: its tool goes on the photo and its controls show. */
  readonly onSelectComponent?: (areaId: string, componentId: string) => void;
  /** Add to mask: a new component of the kind, combined by Add, as one step. */
  readonly onAddComponent?: (areaId: string, kind: ComponentKind) => void;
  /** Values that change what the mask is made of (how a component combines, a component removed), as one step. */
  readonly onComponentsChange?: (changes: Record<string, Json>, label: string) => void;
}

/** Where focus goes once the panel has rendered again. */
type FocusTarget =
  | { readonly kind: 'area'; readonly id: string }
  | { readonly kind: 'new' }
  | { readonly kind: 'extra'; readonly id: string; readonly key: string }
  | { readonly kind: 'addAdjustment'; readonly id: string }
  | { readonly kind: 'component'; readonly id: string; readonly componentId: string | null };

const NONE: ReadonlySet<string> = new Set();

const READOUTS: Readonly<Record<ShapeUnit, SliderReadout>> = {
  percent: { format: (v) => formatShape(v, 'percent'), parse: parseShape },
  degrees: { format: (v) => formatShape(v, 'degrees'), parse: parseShape },
};

/** The brush's size, to half a percent of the photo's long edge. */
const SIZE_READOUT: SliderReadout = { format: (v) => `${Number(v.toFixed(1))} %`, parse: parseShape };

/** How to paint, under a brush's controls; a phone has no Alt or [ and ]. */
const BRUSH_HELP = 'Paint on the photo. Hold Alt to erase. [ and ] change the size.';
const BRUSH_HELP_TOUCH = 'Paint on the photo with one finger. Two fingers move and zoom it.';

interface MenuChoice {
  readonly key: string;
  readonly label: string;
  readonly detail?: string;
  readonly icon?: ReactNode;
  readonly isDisabled?: boolean;
  readonly onSelect: () => void;
}

/** Each kind's icon, in the menus and the list of a mask's components. */
const KIND_ICONS: Readonly<Record<ComponentKind, (size: number) => ReactNode>> = {
  linear: (size) => <Rows2 size={size} aria-hidden />,
  radial: (size) => <Circle size={size} aria-hidden />,
  brush: (size) => <Brush size={size} aria-hidden />,
  brightness: (size) => <SunMedium size={size} aria-hidden />,
  color: (size) => <Palette size={size} aria-hidden />,
};

/** Each kind in the menus: what it is, and its shortcut in New mask. */
const KIND_DETAILS: Readonly<Record<ComponentKind, { readonly detail: string; readonly shortcut?: string }>> = {
  linear: { detail: 'A gradient across the photo', shortcut: 'M' },
  radial: { detail: 'An ellipse', shortcut: 'Shift+M' },
  brush: { detail: 'Paint it on the photo', shortcut: 'B' },
  brightness: { detail: 'Everything as bright as what you click' },
  color: { detail: 'Everything the color of what you click' },
};

const KINDS: readonly ComponentKind[] = ['linear', 'radial', 'brush', 'brightness', 'color'];
const OPS: readonly MaskOp[] = ['add', 'subtract', 'intersect'];
const OP_DETAILS: Readonly<Record<MaskOp, string>> = {
  add: 'Adds its part to the mask',
  subtract: 'Takes its part away from the mask',
  intersect: 'Keeps only where the mask and it meet',
};

interface MenuButtonProps {
  /** The menu's name. */
  readonly label: string;
  /** The button's name, when its content is an icon. */
  readonly ariaLabel?: string;
  readonly title?: string;
  readonly className: string | undefined;
  readonly isDisabled: boolean;
  readonly choices: readonly MenuChoice[];
  readonly buttonData?: Readonly<Record<`data-${string}`, string>>;
  readonly children: ReactNode;
}

/** A row of the menu, with its padding and gap, to tell whether the menu fits under its button. */
const CHOICE_HEIGHT = 36;
const DETAIL_HEIGHT = 18;

/** A button that opens a menu of choices, placed in the window (menu-place.ts). */
function MenuButton({ label, ariaLabel, title, className, isDisabled, choices, buttonData, children }: MenuButtonProps) {
  const [place, setPlace] = useState<MenuPlace | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Where the button was when the menu was placed by it.
  const placedAt = useRef<{ readonly left: number; readonly top: number } | null>(null);
  const close = () => setPlace(null);
  const open = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    placedAt.current = { left: rect.left, top: rect.top };
    const wanted = 16 + choices.reduce((sum, c) => sum + CHOICE_HEIGHT + (c.detail ? DETAIL_HEIGHT : 0), 0);
    setPlace(placeMenu(rect, window.innerHeight, wanted, window.innerWidth));
  };
  const keys = useMenuKeys({ isOpen: place !== null, onClose: close, onOpen: open, triggerRef });
  const isOpen = place !== null;

  // The menu is placed in the window: when the panel scrolls under it, or the window changes, it closes.
  // A scroll that moved nothing (the one that brought the button into view, answering late) leaves it.
  useEffect(() => {
    if (!isOpen) return;
    const onScroll = (e: Event) => {
      if (e.target instanceof Node && keys.menuRef.current?.contains(e.target)) return;
      const rect = triggerRef.current?.getBoundingClientRect();
      const at = placedAt.current;
      if (rect && at && Math.abs(rect.left - at.left) < 1 && Math.abs(rect.top - at.top) < 1) return;
      setPlace(null);
    };
    const onResize = () => setPlace(null);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [isOpen, keys.menuRef]);

  const vars = place
    ? ({
        '--menu-left': `${place.left}px`,
        '--menu-top': place.top === null ? 'auto' : `${place.top}px`,
        '--menu-bottom': place.bottom === null ? 'auto' : `${place.bottom}px`,
        '--menu-max-height': `${place.maxHeight}px`,
      } as CSSProperties)
    : undefined;

  return (
    <span className={styles.menuWrap} style={vars}>
      <button
        ref={triggerRef}
        type="button"
        className={className}
        aria-label={ariaLabel}
        title={title}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        disabled={isDisabled}
        onClick={() => (isOpen ? close() : open())}
        onKeyDown={keys.onTriggerKeyDown}
        {...buttonData}
      >
        {children}
      </button>
      {isOpen && (
        <Menu keys={keys} label={label} className={styles.popup}>
          {choices.map((choice) => (
            <MenuItem
              key={choice.key}
              icon={choice.icon}
              detail={choice.detail}
              disabled={choice.isDisabled}
              onSelect={() => {
                close();
                choice.onSelect();
              }}
            >
              {choice.label}
            </MenuItem>
          ))}
        </Menu>
      )}
    </span>
  );
}

/**
 * The Mask panel (spec 5.4; a mask is an area in the recipe and the
 * engine). Each mask is a section, as the Edit panel's are: its name, a
 * pencil to rename it, Delete and its eye, folded until it is opened. The
 * open one is the selected one, whose handles are on the photo; one is open
 * at a time. Inside: its kinds and Invert; the list of its components
 * (each selects itself, says how it combines with those above it, and has
 * Remove) and Add to mask; then the selected component's controls: for a
 * gradient or an ellipse the shape sliders under a closed Position (the
 * keyboard's way to do what dragging the handles does: WCAG 2.1.1, 2.5.7);
 * for a brush its tool (Size, Feather, Flow, Erase and Follow edges, kept on
 * the device, not in the edit; each stroke carries them) and Clear strokes, since painting is for the pointer and
 * the keyboard takes strokes away with Undo, Clear strokes or Remove; for a
 * brightness or colour range, Pick from photo (a click on the photo sets the
 * range) and the range's sliders, the keyboard's way to the same. Then
 * Amount and the mask's own Exposure, Contrast, Highlights, Shadows,
 * Temperature, Tint and Saturation, and at the bottom Add adjustment,
 * as Lopsy's adjustments have: it gives the mask a further adjustment of
 * its own, any of the Edit panel's other sections (`areaExtras`), drawn as
 * the mask's layer over the photo's edits, and each has a button that takes
 * it off again. One the mask is using shows when the panel opens. The bar at the panel's foot stays
 * in place: New mask, Duplicate. With no mask yet, the middle of the panel
 * has one button, Add a mask. The open mask shows in red for a moment when
 * it is opened or its eye is turned back on; O keeps it shown.
 */
export function MaskPanel({
  recipe,
  selectedId,
  isDisabled,
  onAdd,
  onDuplicate,
  onSelect,
  onRename,
  onInvert,
  onDelete,
  onChange,
  onCommit,
  onDraftChanges,
  onCommitChanges,
  hiddenIds,
  onToggleHidden,
  isHideDisabled,
  shapeFrame,
  onShapeChange,
  onShapeCommit,
  selectedComponentId = null,
  brushSettings = DEFAULT_STROKE_SETTINGS,
  onBrushSettingsChange,
  isPickingRange = false,
  onPickRange,
  onRangeChange,
  onRangeCommit,
  onSelectComponent,
  onAddComponent,
  onComponentsChange,
}: MaskPanelProps) {
  const isMobile = useIsMobile();
  const areas = liveAreas(recipe);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [focusAfter, setFocusAfter] = useState<FocusTarget | null>(null);
  // Folded until asked for; on a phone what folds starts open.
  const [isPositionOpen, setIsPositionOpen] = useState(() => isMobileNow());
  // The further adjustments each mask shows, once shown: added here, or found doing something.
  const [kept, setKept] = useState<Readonly<Record<string, ReadonlySet<string>>>>({});
  const positionId = useId();
  const panelRef = useRef<HTMLElement>(null);
  const isFull = areas.length >= MAX_AREAS;
  const selectedIndex = areas.findIndex((a) => a.id === selectedId);
  const selected = areas[selectedIndex];

  // One that is showing stays while it is taken back to neutral, and after an undo that does so.
  const recipeAreas = recipe.areas;
  useEffect(() => {
    setKept((prev) => {
      let next = prev;
      for (const area of Object.values(recipeAreas ?? {})) {
        const has = prev[area.id];
        const found = areaExtras(area.id, '')
          .filter((extra) => !has?.has(extra.key) && Object.keys(areaEffectResetChanges(recipe, extra.paths)).length > 0)
          .map((extra) => extra.key);
        if (found.length === 0) continue;
        if (next === prev) next = { ...prev };
        (next as Record<string, ReadonlySet<string>>)[area.id] = new Set([...(has ?? []), ...found]);
      }
      return next;
    });
    // Only the areas matter here, and `recipe` is read for them alone.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipeAreas]);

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

  const finishRename = (area: Area, name: string | null) => {
    if (name !== null) onRename(area.id, name.trim());
    setRenaming(null);
    setFocusAfter({ kind: 'area', id: area.id });
  };

  const handleDelete = (index: number) => {
    const area = areas[index];
    if (!area) return;
    const neighbour = areas[index + 1] ?? areas[index - 1];
    onDelete(area.id);
    setFocusAfter(neighbour ? { kind: 'area', id: neighbour.id } : { kind: 'new' });
  };

  const keep = (areaId: string, key: string, isKept: boolean) =>
    setKept((prev) => {
      const next = new Set(prev[areaId] ?? []);
      if (isKept) next.add(key);
      else next.delete(key);
      return { ...prev, [areaId]: next };
    });

  const handleAddExtra = (area: Area, extra: AreaExtraDef) => {
    keep(area.id, extra.key, true);
    setFocusAfter({ kind: 'extra', id: area.id, key: extra.key });
  };

  /** One of a mask's further adjustments: its name with the button that takes it off, then its controls. */
  const extraBlock = (area: Area, label: string, extra: AreaExtraDef, isOff: boolean) => {
    const reset = areaEffectResetChanges(recipe, extra.paths);
    return (
      <div key={extra.key} className={styles.extra} role="group" aria-label={`${label} ${extra.label.toLowerCase()}`} data-extra={extra.key}>
        <div className={styles.extraHeader}>
          <h3 className={styles.extraTitle}>{extra.label}</h3>
          <button
            type="button"
            className={styles.icon}
            aria-label={`Remove ${extra.label}`}
            title={`Remove ${extra.label} from this mask`}
            disabled={isOff}
            onClick={() => {
              keep(area.id, extra.key, false);
              if (Object.keys(reset).length > 0) onCommitChanges(reset, `${label}: remove ${extra.label.toLowerCase()}`);
              setFocusAfter({ kind: 'addAdjustment', id: area.id });
            }}
          >
            <X size={13} aria-hidden />
          </button>
        </div>
        {extra.kind === 'sliders' && extra.controls.map((control) => slider(control, isOff))}
        {extra.kind === 'tabs' && (
          <TabbedControls
            title={`${label} ${extra.label.toLowerCase()}`}
            tabs={extra.tabs}
            sharedControls={extra.shared}
            recipe={recipe}
            isDisabled={isOff}
            onChange={onChange}
            onCommit={onCommit}
            onFieldChange={onDraftChanges}
            onFieldCommit={onCommitChanges}
          />
        )}
        {extra.kind === 'curves' && (
          <CurvesControls
            curves={area.effects.curves}
            pathOf={(channel) => extra.paths.find((path) => path.endsWith(`.curves.${channel}`)) ?? ''}
            historyLabel={(channel) => `${label} curves: ${channel}`}
            isDisabled={isOff}
            onDraft={onDraftChanges}
            onCommit={onCommitChanges}
          />
        )}
        {extra.kind === 'colorCurves' && (
          <ColorCurvesControls
            curves={area.effects.colorCurves}
            pathOf={(curve) => extra.paths.find((path) => path.endsWith(`.colorCurves.${curve}`)) ?? ''}
            historyLabel={(curve) => `${label} color curves: ${curve}`}
            isDisabled={isOff}
            onDraft={onDraftChanges}
            onCommit={onCommitChanges}
          />
        )}
      </div>
    );
  };

  // A mask's own sliders have no photo default: its sharpening and noise reduction start at none.
  const slider = (control: ControlDef, isOff: boolean) => {
    const range = rangeOf(control.path);
    return (
      <EditSlider
        key={control.path}
        label={control.label}
        value={numberAt(recipe, control.path, null)}
        min={range.min}
        max={range.max}
        step={range.step}
        defaultValue={defaultAt(control.path, null)}
        disabled={isOff}
        onChange={(v) => onChange(control, v)}
        onCommit={(v) => onCommit(control, v)}
      />
    );
  };

  const shapeSlider = (area: Area, shape: ShapeComponent, frame: AreaFrame, doc: DocSize, control: AreaShapeControl, isOff: boolean) => (
    <EditSlider
      key={control.key}
      label={control.label}
      value={shapeValue(shape, frame, doc, control.key)}
      min={control.min}
      max={control.max}
      step={control.step}
      defaultValue={control.defaultValue}
      disabled={isOff}
      {...READOUTS[control.unit]}
      onChange={(v) => onShapeChange?.(area.id, shape.id, withShapeValue(shape, frame, doc, control.key, v))}
      onCommit={(v) => onShapeCommit?.(area.id, shape.id, withShapeValue(shape, frame, doc, control.key, v), control.historyLabel)}
    />
  );

  /** A brush's controls: the tool's Size, Feather, Flow, Erase and Follow edges, and Clear strokes, which takes its strokes away as one step. */
  const brushControls = (area: Area, label: string, component: Extract<MaskComponent, { readonly kind: 'brush' }>, isOff: boolean) => {
    const set = (change: Partial<StrokeSettings>, isSliding: boolean) => onBrushSettingsChange?.({ ...brushSettings, ...change }, isSliding);
    const brushSlider = (key: 'size' | 'feather' | 'flow', name: string, range: StrokeRange, readout: SliderReadout, isShownOnPhoto: boolean) => (
      <EditSlider
        label={name}
        value={brushSettings[key]}
        min={range.min}
        max={range.max}
        step={range.step}
        defaultValue={DEFAULT_STROKE_SETTINGS[key]}
        disabled={isOff}
        {...readout}
        onChange={(v) => set({ [key]: v }, isShownOnPhoto)}
        onCommit={(v) => set({ [key]: v }, false)}
      />
    );
    return (
      <div className={styles.brush} role="group" aria-label={`${label} brush`}>
        {brushSlider('size', 'Size', STROKE_SIZE, SIZE_READOUT, true)}
        {brushSlider('feather', 'Feather', STROKE_FEATHER, READOUTS.percent, true)}
        {brushSlider('flow', 'Flow', STROKE_FLOW, READOUTS.percent, false)}
        <div className={styles.brushRow}>
          <button
            type="button"
            className={styles.button}
            aria-pressed={brushSettings.erase}
            title="Paint to take the mask away"
            disabled={isOff}
            onClick={() => set({ erase: !brushSettings.erase }, false)}
          >
            Erase
          </button>
          <button
            type="button"
            className={styles.button}
            aria-pressed={brushSettings.edges}
            title="Keep each stroke to what looks like the photo under the brush's centre"
            disabled={isOff}
            onClick={() => set({ edges: !brushSettings.edges }, false)}
          >
            Follow edges
          </button>
          <button
            type="button"
            className={styles.button}
            title={component.strokes.length === 0 ? 'Nothing painted yet' : 'Take every stroke of this brush away'}
            disabled={isOff || component.strokes.length === 0}
            onClick={() => onCommitChanges(clearStrokesValues(recipe, area.id, component.id), `${label}: clear strokes`)}
          >
            Clear strokes
          </button>
        </div>
        <p className={styles.help}>{isMobile ? BRUSH_HELP_TOUCH : BRUSH_HELP}</p>
      </div>
    );
  };

  /** A brightness or colour range's controls: Pick from photo, the colour's swatch, then its sliders, each writing the whole range. */
  const rangeControls = (area: Area, label: string, component: RangeComponent, isOff: boolean) => {
    const rangeSlider = (key: string, name: string, value: number, defaultValue: number, next: (v: number) => BrightnessRange | ColorRange, stepLabel: (v: number) => string) => {
      const range = rangeOf(`areas.${area.id}.range.${key}`);
      return (
        <EditSlider
          key={key}
          label={name}
          value={value}
          min={range.min}
          max={range.max}
          step={range.step}
          defaultValue={defaultValue}
          disabled={isOff}
          {...(key === 'hue' ? READOUTS.degrees : {})}
          onChange={(v) => onRangeChange?.(area.id, component.id, next(v))}
          onCommit={(v) => onRangeCommit?.(area.id, component.id, next(v), stepLabel(v))}
        />
      );
    };
    return (
      <div className={styles.brush} role="group" aria-label={`${label} ${component.kind} range`}>
        <div className={styles.rangeRow}>
          <button
            type="button"
            className={styles.button}
            aria-pressed={isPickingRange}
            title="Click what the mask should cover in the photo"
            disabled={isOff}
            onClick={() => onPickRange?.(!isPickingRange)}
          >
            <Pipette size={12} aria-hidden />
            <span>Pick from photo</span>
          </button>
          {component.kind === 'color' && (
            <span className={styles.swatch} style={{ '--swatch': swatchCss(component.range) } as CSSProperties} aria-hidden data-testid="range-swatch" />
          )}
        </div>
        {component.kind === 'brightness'
          ? BRIGHTNESS_CONTROLS.map((c) =>
              rangeSlider(c.key, c.label, rangeValue(component.range, c.key), brightnessDefault(c.key), (v) => withBrightnessValue(component.range, c.key, v), (v) => brightnessStepLabel(label, c.key, v)),
            )
          : COLOR_CONTROLS.map((c) =>
              rangeSlider(c.key, c.label, rangeValue(component.range, c.key), colorDefault(c.key), (v) => withColorValue(component.range, c.key, v), (v) => colorStepLabel(label, c.key, v)),
            )}
      </div>
    );
  };

  /**
   * What the mask is made of: a row for each component (its kind, which
   * selects it; how it combines, for all but the first; Remove), then Add
   * to mask. The first combines with nothing, whatever its part says.
   */
  const componentList = (area: Area, label: string, selected: MaskComponent | undefined, isOff: boolean) => {
    const names = componentNames(area);
    const brushes = area.components.filter((c) => c.kind === 'brush').length;
    const isFull = area.components.length >= MAX_COMPONENTS;
    const remove = (component: MaskComponent, name: string) => {
      const next = component.id === selected?.id ? neighbourComponent(area, component.id) : selected?.id ?? null;
      onComponentsChange?.(removeComponent(recipe, area.id, component.id), removeComponentLabel(label, name));
      if (next !== null) onSelectComponent?.(area.id, next);
      setFocusAfter({ kind: 'component', id: area.id, componentId: next });
    };
    const choices: readonly MenuChoice[] = KINDS.map((kind) => {
      const isBrushFull = kind === 'brush' && brushes >= MAX_BRUSHES;
      return {
        key: kind,
        label: COMPONENT_NAMES[kind],
        detail: isBrushFull ? `A mask holds ${MAX_BRUSHES} brushes` : KIND_DETAILS[kind].detail,
        icon: KIND_ICONS[kind](16),
        isDisabled: isBrushFull,
        onSelect: () => onAddComponent?.(area.id, kind),
      };
    });
    return (
      <div className={styles.components}>
        {area.components.length === 0 ? (
          <p className={styles.empty}>Nothing yet: add a component</p>
        ) : (
          <ul className={styles.componentList} role="list" aria-label={`${label} components`}>
            {area.components.map((component, i) => {
              const name = names[i] ?? COMPONENT_NAMES[component.kind];
              const isSelected = component.id === selected?.id;
              return (
                <li key={component.id} className={styles.componentRow} data-component={component.id} data-selected={isSelected || undefined}>
                  <button
                    type="button"
                    className={styles.componentButton}
                    aria-pressed={isSelected}
                    disabled={isDisabled}
                    onClick={() => onSelectComponent?.(area.id, component.id)}
                  >
                    {KIND_ICONS[component.kind](14)}
                    <span className={styles.componentName}>{name}</span>
                  </button>
                  {i > 0 && (
                    <MenuButton
                      label={`How ${name} combines`}
                      ariaLabel={`How ${name} combines: ${OP_LABELS[component.op]}`}
                      title={`How ${name} combines with what is above it`}
                      className={styles.opButton}
                      isDisabled={isOff}
                      choices={OPS.map((op) => ({
                        key: op,
                        label: OP_LABELS[op],
                        detail: OP_DETAILS[op],
                        onSelect: () => {
                          if (op !== component.op) onComponentsChange?.({ [`${componentPath(area.id, component.id)}op`]: op }, opStepLabel(label, name, op));
                        },
                      }))}
                    >
                      <span>{OP_LABELS[component.op]}</span>
                      <ChevronDown size={12} aria-hidden />
                    </MenuButton>
                  )}
                  <button
                    type="button"
                    className={styles.icon}
                    aria-label={`Remove ${name} from ${label}`}
                    title={`Remove ${name}`}
                    disabled={isOff}
                    onClick={() => remove(component, name)}
                  >
                    <X size={13} aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <div className={styles.addRow}>
          <MenuButton
            label="Add to mask"
            title={isFull ? `A mask holds ${MAX_COMPONENTS} components` : undefined}
            className={styles.addAdjustment}
            isDisabled={isOff || isFull}
            buttonData={{ 'data-add-component': '' }}
            choices={choices}
          >
            <Plus size={12} aria-hidden />
            <span>Add to mask</span>
          </MenuButton>
        </div>
      </div>
    );
  };

  /** The Position sliders of a linear or radial component, under a heading that opens and closes them. */
  const positionControls = (area: Area, label: string, shape: ShapeComponent, isOff: boolean) =>
    shapeFrame && (
      <div className={styles.position}>
        <h3 className={styles.subheading}>
          <button type="button" className={styles.disclosure} aria-expanded={isPositionOpen} aria-controls={positionId} onClick={() => setIsPositionOpen((v) => !v)}>
            {isPositionOpen ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
            <span>Position</span>
          </button>
        </h3>
        <div id={positionId} className={styles.shape} role="group" aria-label={`${label} position`} hidden={!isPositionOpen}>
          {isPositionOpen && shapeControls(shape).map((control) => shapeSlider(area, shape, shapeFrame.frame, shapeFrame.doc, control, isOff))}
        </div>
      </div>
    );

  const maskSection = (area: Area, index: number) => {
    const label = areaLabel(area, index);
    const isOpen = area.id === selectedId;
    const isHidden = hiddenIds.has(area.id);
    const isOff = isDisabled || isHidden;
    const all = areaExtras(area.id, label);
    const shown = kept[area.id] ?? NONE;
    const extras = all.filter((extra) => shown.has(extra.key) || Object.keys(areaEffectResetChanges(recipe, extra.paths)).length > 0);
    const waiting = all.filter((extra) => !extras.includes(extra));
    const component = isOpen ? selectedComponentOf(area, selectedComponentId) : undefined;
    return (
      <div key={area.id} data-mask={area.id}>
        <EditSection
          title={label}
          isOpen={isOpen}
          onToggle={() => onSelect(isOpen ? null : area.id)}
          isChanged={isAreaInUse(area)}
          toggleData={{ 'data-area-id': area.id }}
          titleAction={
            <button
              type="button"
              className={styles.icon}
              aria-label={`Rename ${label}`}
              title="Rename"
              disabled={isDisabled}
              onClick={() => setRenaming({ id: area.id, name: area.name })}
            >
              <Pencil size={13} aria-hidden />
            </button>
          }
          titleEditor={
            renaming?.id === area.id ? (
              <form
                className={styles.rename}
                onSubmit={(e) => {
                  e.preventDefault();
                  finishRename(area, renaming.name);
                }}
              >
                <input
                  className={styles.input}
                  aria-label="Mask name"
                  value={renaming.name}
                  placeholder={label}
                  autoFocus
                  maxLength={60}
                  onChange={(e) => setRenaming({ id: area.id, name: e.currentTarget.value })}
                  onBlur={() => setRenaming(null)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Escape') return;
                    e.preventDefault();
                    finishRename(area, null);
                  }}
                />
              </form>
            ) : undefined
          }
          actions={
            <button type="button" className={styles.icon} aria-label={`Delete ${label}`} title="Delete" disabled={isDisabled} onClick={() => handleDelete(index)}>
              <Trash2 size={14} aria-hidden />
            </button>
          }
          hide={{ isHidden, isDisabled: isHideDisabled, onToggle: () => onToggleHidden(area.id) }}
        >
          <div className={styles.kindRow}>
            <span className={styles.kind}>{maskKindLabel(area)}</span>
            <button
              type="button"
              className={styles.button}
              aria-label={`Invert ${label}`}
              aria-pressed={area.invert}
              title="Adjust the rest of the photo instead"
              disabled={isOff}
              onClick={() => onInvert(area.id, !area.invert)}
            >
              Invert
            </button>
          </div>
          {isOpen && componentList(area, label, component, isOff)}
          {component && isShapeComponent(component) && positionControls(area, label, component, isOff)}
          {component?.kind === 'brush' && brushControls(area, label, component, isOff)}
          {(component?.kind === 'brightness' || component?.kind === 'color') && rangeControls(area, label, component, isOff)}
          <div className={styles.controls} aria-label={`${label} adjustments`} role="group">
            {slider({ path: `areas.${area.id}.amount`, label: 'Amount', historyLabel: `${label} amount` }, isOff)}
            {AREA_SLIDERS.map((s) =>
              slider({ path: `areas.${area.id}.adjustments.${s.key}`, label: s.label, historyLabel: `${label} ${s.label.toLowerCase()}` }, isOff),
            )}
          </div>
          {extras.map((extra) => extraBlock(area, label, extra, isOff))}
          {waiting.length > 0 && (
            <div className={styles.addRow}>
              <MenuButton
                label="Adjustments"
                className={styles.addAdjustment}
                isDisabled={isOff}
                buttonData={{ 'data-add-adjustment': '' }}
                choices={waiting.map((extra) => ({ key: extra.key, label: extra.label, onSelect: () => handleAddExtra(area, extra) }))}
              >
                <Plus size={12} aria-hidden />
                <span>Add adjustment</span>
              </MenuButton>
            </div>
          )}
        </EditSection>
      </div>
    );
  };

  const kinds: readonly MenuChoice[] = KINDS.map((kind) => {
    const { detail, shortcut } = KIND_DETAILS[kind];
    return { key: kind, label: COMPONENT_NAMES[kind], detail: shortcut ? `${detail} (${shortcut})` : detail, icon: KIND_ICONS[kind](16), onSelect: () => onAdd(kind) };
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
        {areas.map(maskSection)}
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
            if (selected) onDuplicate(selected.id);
          }}
        >
          <Copy size={16} aria-hidden />
        </button>
      </div>
    </section>
  );
}
