import { useState, type KeyboardEvent } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import { handleRadioKeys, radioTabIndex } from '@lopsy/ui/a11y/radio-keys';
import { MAX_SPOTS, SPOT_MODES, liveSpots, type Recipe, type Spot, type SpotFields, type SpotMode } from '@lopsy/photos-core/library/recipe';
import type { AreaFrame } from '../../engine/areas';
import { EditSection, type SectionHide } from '../EditSection/EditSection';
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
  /** The tool's settings for the next spot. */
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

const HELP = 'Click a spot on the photo to fix it, or paint over a longer one. A source nearby is chosen for you: drag either circle to move it. [ and ] change the size; Delete removes the selected spot.';
const HELP_TOUCH = 'Tap a spot on the photo to fix it, or paint over a longer one with one finger. A source nearby is chosen for you: drag either circle to move it.';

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

/**
 * Spot fixes: the tool's Heal or Clone, Size, Feather and Opacity, which
 * are the selected spot's while one is selected and the next spot's
 * otherwise; the selected spot's place and its source's as fields, the
 * keyboard's way to do what dragging its circles does; and the list of
 * spots. The photo shows them (`SpotHandles`) while this is open.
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
  const [isOpen, setIsOpen] = useState(true);
  const spots = liveSpots(recipe);
  const index = spots.findIndex((s) => s.id === selectedId);
  const selected = index >= 0 ? spots[index] : undefined;
  const label = selected ? spotLabel(index) : 'New spots';
  const isOff = isDisabled || hide.isHidden;
  const isFull = spots.length >= MAX_SPOTS;

  // The selected spot's value, or the tool's.
  const mode = selected?.mode ?? settings.mode;
  const size = selected ? radiusToSize(selected.shape.r) : settings.size;
  const feather = selected?.feather ?? settings.feather;
  const opacity = selected?.opacity ?? settings.opacity;

  const withSize = (spot: Spot, v: number): SpotFields => ({ ...spotFields(spot), shape: { ...spot.shape, r: sizeToRadius(v) } });

  const setting = (key: 'size' | 'feather' | 'opacity', name: string, range: SpotRange, value: number, readout: SliderReadout | null, isShownOnPhoto: boolean) => {
    const next = (spot: Spot, v: number): SpotFields => (key === 'size' ? withSize(spot, v) : { ...spotFields(spot), [key]: v });
    return (
      <EditSlider
        key={key}
        label={name}
        value={value}
        min={range.min}
        max={range.max}
        step={range.step}
        defaultValue={DEFAULT_SPOT_SETTINGS[key]}
        disabled={isOff}
        {...(readout ?? {})}
        onChange={(v) => {
          if (selected) onDraft(selected.id, next(selected, v));
          else onSettingsChange({ ...settings, [key]: v }, isShownOnPhoto);
        }}
        onCommit={(v) => {
          if (selected) onCommit(selected.id, next(selected, v), `${spotLabel(index)}: ${name.toLowerCase()}`);
          else onSettingsChange({ ...settings, [key]: v }, false);
        }}
      />
    );
  };

  const pickMode = (next: SpotMode) => {
    if (next === mode) return;
    if (selected) onCommit(selected.id, { ...spotFields(selected), mode: next }, `${spotLabel(index)}: ${next}`);
    else onSettingsChange({ ...settings, mode: next }, false);
  };

  const placeField = (spot: Spot, key: SpotPlaceKey, name: string, history: string) => {
    if (!placeFrame) return null;
    const { frame, doc } = placeFrame;
    const isSource = key === 'sourceAcross' || key === 'sourceDown';
    const place = spotPlace(spot, frame, doc);
    return (
      <EditSlider
        key={key}
        label={name}
        value={place[key]}
        min={isSource ? -50 : 0}
        max={isSource ? 150 : 100}
        step={0.1}
        defaultValue={place[key]}
        disabled={isOff}
        {...PERCENT}
        onChange={(v) => onDraft(spot.id, withSpotPlace(spotFields(spot), frame, doc, key, v))}
        onCommit={(v) => onCommit(spot.id, withSpotPlace(spotFields(spot), frame, doc, key, v), `Spot fix: ${history}`)}
      />
    );
  };

  const handleListKey = (e: KeyboardEvent<HTMLButtonElement>, spot: Spot) => {
    if ((e.key === 'Delete' || e.key === 'Backspace') && !isOff) {
      e.preventDefault();
      e.stopPropagation();
      onDelete(spot.id);
    }
  };

  const countText = spots.length === 0 ? 'No spot fixes yet' : spots.length === 1 ? '1 spot fix' : `${spots.length} spot fixes`;

  return (
    <div className={styles.panel} data-testid="spot-panel">
      <div className={styles.body}>
        <EditSection
          title="Spot fixes"
          isOpen={isOpen}
          onToggle={() => setIsOpen(!isOpen)}
          isChanged={spots.length > 0}
          hide={hide}
          actions={
            <button
              type="button"
              className={styles.reset}
              aria-label="Delete every spot fix"
              title="Delete every spot fix"
              disabled={isDisabled || spots.length === 0}
              onClick={onDeleteAll}
            >
              <RotateCcw size={14} aria-hidden />
            </button>
          }
        >
          <p className={styles.help}>{isTouch ? HELP_TOUCH : HELP}</p>
          <div className={styles.group} role="group" aria-label={label} data-spot-settings={selected ? selected.id : 'new'}>
            <div className={styles.groupHead}>
              <span className={styles.groupName}>{label}</span>
              {selected && (
                <button type="button" className={styles.textButton} disabled={isOff} onClick={() => onSelect(null)}>
                  Done
                </button>
              )}
            </div>
            <div className={styles.modes} role="radiogroup" aria-label={`${label} mode`} onKeyDown={(e) => handleRadioKeys(e, (i) => pickMode(SPOT_MODES[i] ?? 'heal'))}>
              {SPOT_MODES.map((m, i) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={m === mode}
                  tabIndex={radioTabIndex(i, SPOT_MODES.indexOf(mode))}
                  className={styles.mode}
                  title={MODE_DETAILS[m]}
                  disabled={isOff}
                  onClick={() => pickMode(m)}
                >
                  {MODE_NAMES[m]}
                </button>
              ))}
            </div>
            {setting('size', 'Size', SPOT_SIZE, size, PERCENT, true)}
            {setting('feather', 'Feather', SPOT_FEATHER, feather, null, true)}
            {setting('opacity', 'Opacity', SPOT_OPACITY, opacity, null, false)}
            {selected && PLACE_FIELDS.map((f) => placeField(selected, f.key, f.label, f.history))}
            {selected && (
              <button type="button" className={styles.deleteButton} disabled={isOff} onClick={() => onDelete(selected.id)}>
                <Trash2 size={14} aria-hidden />
                <span>Delete {spotLabel(index)}</span>
              </button>
            )}
          </div>
          {spots.length > 0 && (
            <ol className={styles.list} aria-label="Spots">
              {spots.map((spot, i) => (
                <li key={spot.id}>
                  <button
                    type="button"
                    className={styles.item}
                    aria-pressed={spot.id === selectedId}
                    data-spot-id={spot.id}
                    disabled={isDisabled}
                    onClick={() => onSelect(spot.id === selectedId ? null : spot.id)}
                    onKeyDown={(e) => handleListKey(e, spot)}
                  >
                    <span>{spotLabel(i)}</span>
                    <span className={styles.kind}>{kindText(spot)}</span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </EditSection>
      </div>
      <p className={styles.foot} role="status">
        {countText}
        {isFull ? `: the most a photo holds. Delete one to add another.` : ''}
      </p>
    </div>
  );
}
