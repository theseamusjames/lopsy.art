import { useState, type KeyboardEvent } from 'react';
import { ChevronDown, ChevronRight, Eye, EyeOff, Trash2 } from 'lucide-react';
import { SectionReset } from '../SectionReset/SectionReset';
import { handleRadioKeys, radioTabIndex } from '@lopsy/ui/a11y/radio-keys';
import { MAX_SPOTS, SPOT_MODES, liveSpots, type Recipe, type Spot, type SpotFields, type SpotMode } from '@lopsy/photos-core/library/recipe';
import type { AreaFrame } from '../../engine/areas';
import type { SectionHide } from '../EditSection/EditSection';
import { EditSlider, type SliderReadout } from '../EditSlider/EditSlider';
import {
  DEFAULT_SPOT_SETTINGS,
  SPOT_FEATHER,
  SPOT_OPACITY,
  SPOT_SIZE,
  radiusToSize,
  sizeToRadius,
  spotFields,
  spotLabel,
  spotPlace,
  withSpotPlace,
  type SpotPlaceKey,
  type SpotRange,
  type SpotToolSettings,
} from '../spot-edit';
import styles from './SpotPanel.module.css';

export interface SpotPanelProps {
  /** The recipe as shown (a drag's draft included). */
  readonly recipe: Recipe;
  readonly selectedId: string | null;
  readonly isDisabled: boolean;
  /** How the document sits on the source, and its size: the place fields need both; null hides them. */
  readonly placeFrame: { readonly frame: AreaFrame; readonly doc: { readonly width: number; readonly height: number } } | null;
  /** The tool's settings for the next spot: a change to a spot's Heal or Clone, Size, Feather or Opacity carries to it. */
  readonly settings: SpotToolSettings;
  /** `isSliding` while Size or Feather is dragged, which shows the tool's ring at the photo's middle. */
  readonly onSettingsChange: (settings: SpotToolSettings, isSliding: boolean) => void;
  readonly hide: SectionHide;
  /** A phone: no pointer to click with, no [ and ]. */
  readonly isTouch?: boolean;
  readonly onSelect: (id: string | null) => void;
  /** A spot's fields while a slider moves. */
  readonly onDraft: (id: string, spot: SpotFields) => void;
  /** A spot's fields once a change is let go, as one step named `label`. */
  readonly onCommit: (id: string, spot: SpotFields, label: string) => void;
  readonly onDelete: (id: string) => void;
  readonly onDeleteAll: () => void;
}

const PERCENT: SliderReadout = {
  format: (v) => `${Number(v.toFixed(1))} %`,
  parse: (text) => {
    const n = Number.parseFloat(text.replace('%', '').replace('−', '-').trim());
    return Number.isFinite(n) ? n : null;
  },
};

const MODE_NAMES: Readonly<Record<SpotMode, string>> = { heal: 'Heal', clone: 'Clone' };
const MODE_DETAILS: Readonly<Record<SpotMode, string>> = {
  heal: 'Heal: the source’s texture, blended into the light and colour around the spot',
  clone: 'Clone: the source copied as it is',
};

/** Where a spot is and where its source is, as fields: percent of the photo as shown. */
const PLACE_FIELDS: readonly { readonly key: SpotPlaceKey; readonly label: string; readonly history: string }[] = [
  { key: 'across', label: 'Across', history: 'move' },
  { key: 'down', label: 'Down', history: 'move' },
  { key: 'sourceAcross', label: 'Source across', history: 'move source' },
  { key: 'sourceDown', label: 'Source down', history: 'move source' },
];

function kindText(spot: Spot): string {
  return `${MODE_NAMES[spot.mode]}${spot.shape.kind === 'brush' ? ', brushed' : ''}`;
}

const NONE: ReadonlySet<string> = new Set();

/**
 * Spot fixes: one list of the photo's spots, as Lopsy lists its layers. A
 * click on the photo adds a spot, the last row, selected; a row unfolds
 * to its spot's form (Heal or Clone, Size, Feather, Opacity, and where it
 * and its source are, the keyboard's way to do what dragging does), and
 * its trash takes it away. The photo shows the selected spot's outlines
 * (`SpotHandles`). A change to a spot's mode, size, feather or opacity is
 * also the next spot's.
 */
export function SpotPanel({
  recipe,
  selectedId,
  isDisabled,
  placeFrame,
  settings,
  onSettingsChange,
  hide,
  isTouch = false,
  onSelect,
  onDraft,
  onCommit,
  onDelete,
  onDeleteAll,
}: SpotPanelProps) {
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(NONE);
  const spots = liveSpots(recipe);
  const isOff = isDisabled || hide.isHidden;
  const isFull = spots.length >= MAX_SPOTS;

  const toggleFold = (spot: Spot) => {
    const isOpening = !unfolded.has(spot.id);
    setUnfolded((prev) => {
      const next = new Set(prev);
      if (!next.delete(spot.id)) next.add(spot.id);
      return next;
    });
    // Unfolding a row selects its spot, so the photo shows it.
    if (isOpening && spot.id !== selectedId) onSelect(spot.id);
  };

  const handleRowKey = (e: KeyboardEvent<HTMLElement>, spot: Spot) => {
    if ((e.key === 'Delete' || e.key === 'Backspace') && !isOff) {
      e.preventDefault();
      e.stopPropagation();
      onDelete(spot.id);
    } else if (e.key === 'Escape' && selectedId !== null) {
      // Escape lets the selection go before it leaves the Edit view.
      e.preventDefault();
      e.stopPropagation();
      onSelect(null);
    }
  };

  const form = (spot: Spot, index: number) => {
    const name = spotLabel(index);
    const setting = (key: 'size' | 'feather' | 'opacity', label: string, range: SpotRange, value: number, readout: SliderReadout | null) => {
      const next = (v: number): SpotFields => (key === 'size' ? { ...spotFields(spot), shape: { ...spot.shape, r: sizeToRadius(v) } } : { ...spotFields(spot), [key]: v });
      return (
        <EditSlider
          key={key}
          label={label}
          value={value}
          min={range.min}
          max={range.max}
          step={range.step}
          defaultValue={DEFAULT_SPOT_SETTINGS[key]}
          disabled={isOff}
          {...(readout ?? {})}
          onChange={(v) => onDraft(spot.id, next(v))}
          onCommit={(v) => {
            onCommit(spot.id, next(v), `${name}: ${label.toLowerCase()}`);
            onSettingsChange({ ...settings, [key]: v }, false);
          }}
        />
      );
    };
    const pickMode = (mode: SpotMode) => {
      if (mode === spot.mode) return;
      onCommit(spot.id, { ...spotFields(spot), mode }, `${name}: ${mode}`);
      onSettingsChange({ ...settings, mode }, false);
    };
    const placeField = (key: SpotPlaceKey, label: string, history: string) => {
      if (!placeFrame) return null;
      const { frame, doc } = placeFrame;
      const isSource = key === 'sourceAcross' || key === 'sourceDown';
      const place = spotPlace(spot, frame, doc);
      return (
        <EditSlider
          key={key}
          label={label}
          value={place[key]}
          min={isSource ? -50 : 0}
          max={isSource ? 150 : 100}
          step={0.1}
          defaultValue={place[key]}
          disabled={isOff}
          isPosition
          {...PERCENT}
          onChange={(v) => onDraft(spot.id, withSpotPlace(spotFields(spot), frame, doc, key, v))}
          onCommit={(v) => onCommit(spot.id, withSpotPlace(spotFields(spot), frame, doc, key, v), `Spot fix: ${history}`)}
        />
      );
    };
    return (
      <div className={styles.form} role="group" aria-label={name} data-spot-settings={spot.id}>
        <div className={styles.modes} role="radiogroup" aria-label={`${name} mode`} onKeyDown={(e) => handleRadioKeys(e, (i) => pickMode(SPOT_MODES[i] ?? 'heal'))}>
          {SPOT_MODES.map((m, i) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={m === spot.mode}
              tabIndex={radioTabIndex(i, SPOT_MODES.indexOf(spot.mode))}
              className={styles.mode}
              title={MODE_DETAILS[m]}
              disabled={isOff}
              onClick={() => pickMode(m)}
            >
              {MODE_NAMES[m]}
            </button>
          ))}
        </div>
        {setting('size', 'Size', SPOT_SIZE, radiusToSize(spot.shape.r), PERCENT)}
        {setting('feather', 'Feather', SPOT_FEATHER, spot.feather, null)}
        {setting('opacity', 'Opacity', SPOT_OPACITY, spot.opacity, null)}
        {PLACE_FIELDS.map((f) => placeField(f.key, f.label, f.history))}
      </div>
    );
  };

  return (
    <div className={styles.panel} data-testid="spot-panel">
      <header className={styles.header}>
        <h2 className={styles.title}>
          Spot fixes
          {spots.length > 0 && <span className={styles.changed} aria-hidden="true" title="In use: the photo has spot fixes" />}
          {spots.length > 0 && <span className="sr-only">, in use</span>}
          {hide.isHidden && <span className="sr-only">, hidden</span>}
        </h2>
        <div className={styles.actions}>
          <SectionReset title="Spot removal" label="Delete every spot fix" isDisabled={isDisabled || spots.length === 0} onReset={onDeleteAll} />
          <button
            type="button"
            className={styles.eye}
            aria-label="Hide Spot fixes"
            aria-pressed={hide.isHidden}
            title={hide.isHidden ? 'Show Spot fixes again' : 'Hide Spot fixes: see the photo without them'}
            disabled={hide.isDisabled}
            onClick={hide.onToggle}
          >
            {hide.isHidden ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
          </button>
        </div>
      </header>
      <div className={styles.body}>
        {spots.length === 0 ? (
          <p className={styles.empty}>{isTouch ? 'Tap the photo to add a spot.' : 'Click the photo to add a spot.'}</p>
        ) : (
          <ol className={styles.list} aria-label="Spots">
            {spots.map((spot, i) => {
              const name = spotLabel(i);
              const isOpen = unfolded.has(spot.id);
              const isSelected = spot.id === selectedId;
              return (
                <li key={spot.id} className={styles.row} data-selected={isSelected || undefined} data-spot-row={spot.id}>
                  <div className={styles.rowHead}>
                    <button
                      type="button"
                      className={styles.fold}
                      aria-label={`${isOpen ? 'Fold' : 'Unfold'} ${name}`}
                      aria-expanded={isOpen}
                      disabled={isDisabled}
                      onClick={() => toggleFold(spot)}
                    >
                      {isOpen ? <ChevronDown size={12} aria-hidden /> : <ChevronRight size={12} aria-hidden />}
                    </button>
                    <button
                      type="button"
                      className={styles.item}
                      aria-pressed={isSelected}
                      title={isTouch ? undefined : `${name}: Delete removes it, Escape selects none`}
                      data-spot-id={spot.id}
                      disabled={isDisabled}
                      onClick={() => onSelect(isSelected ? null : spot.id)}
                      onKeyDown={(e) => handleRowKey(e, spot)}
                    >
                      <span>{name}</span>
                      <span className={styles.kind}>{kindText(spot)}</span>
                    </button>
                    <button
                      type="button"
                      className={styles.trash}
                      aria-label={`Delete ${name}`}
                      title={isTouch ? `Delete ${name}` : `Delete ${name} (Delete, with the spot selected)`}
                      disabled={isOff}
                      onClick={() => onDelete(spot.id)}
                    >
                      <Trash2 size={14} aria-hidden />
                    </button>
                  </div>
                  {isOpen && form(spot, i)}
                </li>
              );
            })}
          </ol>
        )}
      </div>
      {isFull && (
        <p className={styles.foot} role="status">
          {spots.length} spot fixes: the most a photo holds. Delete one to add another.
        </p>
      )}
    </div>
  );
}
