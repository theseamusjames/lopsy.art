import { useEffect, useRef, useState } from 'react';
import { SegmentedTabs } from '@lopsy/ui/SegmentedTabs';
import { useTabs } from '@lopsy/ui/use-tabs';
import { PRESET_GROUPS, presetSections, type PresetGroupChoice } from '../../tools/brush/preset-groups';
import type { BrushPreset } from '../../types/brush';
import { PresetStroke } from './PresetStroke';
import styles from './PresetGallery.module.css';

const TABS: ReadonlyArray<{ readonly id: PresetGroupChoice; readonly label: string }> = [{ id: 'all', label: 'All' }, ...PRESET_GROUPS];
const TAB_IDS = TABS.map((t) => t.id);

function useStrokePictures(): ReadonlyMap<string, string> | null {
  const [pictures, setPictures] = useState<ReadonlyMap<string, string> | null>(null);
  useEffect(() => {
    let isGone = false;
    import('../../tools/brush/preset-strokes')
      .then((m) => m.PRESET_STROKE_URLS, () => new Map<string, string>())
      .then((urls) => { if (!isGone) setPictures(urls); });
    return () => { isGone = true; };
  }, []);
  return pictures;
}

interface PresetGalleryProps {
  readonly presets: readonly BrushPreset[];
  readonly activePresetId: string | null;
  readonly group: PresetGroupChoice;
  readonly onGroupChange: (group: PresetGroupChoice) => void;
  readonly onChoose: (id: string) => void;
}

/** Every brush preset with its name and a stroke it draws, by group. */
export function PresetGallery({ presets, activePresetId, group, onGroupChange, onChoose }: PresetGalleryProps) {
  const { tabProps, panelProps } = useTabs(TAB_IDS, group, onGroupChange);
  const pictures = useStrokePictures();
  const panelRef = useRef<HTMLDivElement>(null);
  const sections = presetSections(presets, group);

  // Each group opens at its top, or as far down as the brush in use is.
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    panel.scrollTop = 0;
    panel.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [group]);

  return (
    <div className={styles.gallery}>
      <SegmentedTabs label="Preset groups" tabs={TABS} tabProps={tabProps} />
      <div ref={panelRef} className={styles.panel} {...panelProps}>
        {sections.map((section) => (
          <section key={section.id} className={styles.section} aria-label={section.label}>
            {group === 'all' && <h3 className={styles.heading}>{section.label}</h3>}
            <div className={styles.grid}>
              {section.presets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={styles.preset}
                  onClick={() => onChoose(preset.id)}
                  aria-label={`Brush preset: ${preset.name}`}
                  aria-pressed={preset.id === activePresetId}
                  title={preset.name}
                >
                  <PresetStroke preset={preset} pictures={pictures} />
                  <span className={styles.name}>{preset.name}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
        {sections.length === 0 && (
          <p className={styles.empty}>
            {group === 'yours' ? 'Brushes you import, save or define are kept here until you reload the page.' : 'Loading…'}
          </p>
        )}
      </div>
    </div>
  );
}
