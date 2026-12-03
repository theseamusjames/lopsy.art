import { useId, useRef, useState, type ChangeEvent } from 'react';
import { ChevronDown, Printer } from 'lucide-react';
import { handleRadioKeys, radioTabIndex } from '@lopsy/ui/a11y/radio-keys';
import { MAX_PRINT_PROFILE_BYTES, printProfileName } from '@lopsy/photos-core/library/print-profiles';
import { Button } from '../../components/Button/Button';
import { IconButton } from '../../components/IconButton/IconButton';
import { Popover } from '../../components/Popover/Popover';
import { track } from '../../app/track';
import { printProfileFileError } from '../../app/file-error-events';
import type { PrintProfileSummary } from '../../engine/print-profile-summary';
import type { PrintIntent } from '../../engine/print-intent';
import { chosenProfile, rememberProfileBytes, usePrintPreview, type PrintProfileShelf } from '../print-preview';
import styles from './PrintPreview.module.css';

export interface PrintPreviewProps {
  /** Where the printer profiles are kept. */
  readonly shelf: PrintProfileShelf;
  readonly isDisabled?: boolean;
  /** Why this device cannot preview a print (the 8-bit fallback): the toggle says so and does nothing. */
  readonly unavailable?: string;
  /** Reads a profile's bytes with the engine (print-profile.ts `describePrintProfileBytes`); throws its refusal. */
  readonly describe: (bytes: Uint8Array) => PrintProfileSummary;
}

const INTENTS: readonly { readonly id: PrintIntent; readonly label: string; readonly hint: string }[] = [
  { id: 'fit', label: 'Fit them in smoothly', hint: 'Every colour moves a little, so shades stay apart.' },
  { id: 'clip', label: 'Clip them, keep the rest exact', hint: 'Colours the printer can make stay as they are.' },
];

/**
 * Preview a print, beside the clipping warnings in the Edit view's top
 * bar: a toggle that shows the photo as the chosen printer and paper
 * would print it (print-preview.ts), and a button that opens its options:
 * the profile (added from an ICC file, kept in the library), how colours
 * the printer cannot make are brought in, the paper's white, and the mark
 * for what it cannot make. A view of the screen only: never in an export,
 * never in the recipe.
 */
export function PrintPreview({ shelf, isDisabled = false, unavailable, describe }: PrintPreviewProps) {
  const choice = usePrintPreview();
  const [isOpen, setIsOpen] = useState(false);
  const [isWorking, setIsWorking] = useState(false);
  // What the last add or remove did, said in the panel (a live region), where the person is.
  const [message, setMessage] = useState<{ readonly kind: 'done' | 'error'; readonly text: string } | null>(null);
  const say = (kind: 'done' | 'error', text: string) => setMessage({ kind, text });
  const fileRef = useRef<HTMLInputElement>(null);
  const id = useId();
  const profile = chosenProfile(shelf.profiles, choice.profileId);
  const isOn = choice.isOn && profile !== null;

  const toggle = () => {
    // Nothing to preview with yet: the options open, where a profile is added.
    if (!profile) {
      setIsOpen(true);
      return;
    }
    choice.set({ isOn: !choice.isOn, profileId: profile.id });
  };

  const addFile = async (file: File) => {
    setMessage(null);
    if (file.size > MAX_PRINT_PROFILE_BYTES) {
      say('error', `“${file.name}” is larger than the ${MAX_PRINT_PROFILE_BYTES / (1024 * 1024)} MB a printer profile is read up to.`);
      track.error(printProfileFileError('too-large', MAX_PRINT_PROFILE_BYTES));
      return;
    }
    setIsWorking(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let summary;
      try {
        summary = describe(bytes);
      } catch (err) {
        say('error', `“${file.name}” cannot be used to preview a print. ${err instanceof Error ? err.message : String(err)}`);
        track.error(printProfileFileError('unreadable', MAX_PRINT_PROFILE_BYTES));
        return;
      }
      const added = await shelf.add({ content: file, name: printProfileName(summary.description, file.name), device: summary.device });
      rememberProfileBytes(added, bytes);
      choice.set({ profileId: added.id, isOn: true });
      say('done', `Added “${added.name}”. The print preview is on.`);
    } catch (err) {
      say('error', `The profile could not be kept in the library. ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsWorking(false);
    }
  };

  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void addFile(file);
  };

  const remove = async () => {
    if (!profile) return;
    setMessage(null);
    setIsWorking(true);
    try {
      await shelf.remove(profile);
      choice.set({ profileId: null, isOn: false });
      say('done', `Removed “${profile.name}”.`);
    } catch (err) {
      say('error', `The profile could not be removed. ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsWorking(false);
    }
  };

  const intentIndex = INTENTS.findIndex((i) => i.id === choice.intent);
  const title = profile ? (isOn ? `Stop previewing the print on ${profile.name}` : `Preview the print on ${profile.name}`) : 'Preview a print: add a printer profile first';

  return (
    <div className={styles.control}>
      <IconButton
        size="sm"
        className={styles.toggle}
        label="Preview a print"
        title={unavailable ?? title}
        icon={<Printer size={16} aria-hidden />}
        pressed={isOn}
        disabled={isDisabled}
        {...(unavailable !== undefined ? { unavailable } : {})}
        onClick={toggle}
        data-testid="tool-print-preview"
      />
      <div className={styles.anchor}>
        <IconButton
          size="sm"
          className={styles.more}
          label="Print preview options"
          icon={<ChevronDown size={14} aria-hidden />}
          active={isOpen}
          aria-expanded={isOpen}
          aria-haspopup="dialog"
          disabled={isDisabled || unavailable !== undefined}
          onClick={() => setIsOpen((open) => !open)}
          data-testid="print-preview-options"
        />
        {isOpen && (
          <Popover label="Preview a print" align="end" onClose={() => setIsOpen(false)}>
            <div className={styles.panel} data-testid="print-preview-panel">
              <p className={styles.lead}>
                See the photo as a printer and paper would print it, from the ICC profile made for them. Only the screen shows it:
                exports are unchanged.
              </p>
              {shelf.profiles.length > 0 ? (
                <label className={styles.field}>
                  <span className={styles.legend}>Printer and paper</span>
                  <select
                    className={styles.select}
                    value={profile?.id ?? ''}
                    disabled={isWorking}
                    onChange={(e) => choice.set({ profileId: e.target.value || null })}
                  >
                    {!profile && <option value="">Choose a profile</option>}
                    {shelf.profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.device === 'cmyk' ? `${p.name} (CMYK)` : p.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <p className={styles.hint}>No printer profiles yet. Add the .icc or .icm file your printer's or paper's maker offers for the paper.</p>
              )}
              <div className={styles.row}>
                <Button size="sm" onClick={() => fileRef.current?.click()} aria-disabled={isWorking || undefined}>
                  Add a profile…
                </Button>
                {profile && (
                  <Button size="sm" onClick={() => void remove()} aria-disabled={isWorking || undefined}>
                    Remove
                  </Button>
                )}
                <input
                  ref={fileRef}
                  className={styles.file}
                  type="file"
                  accept=".icc,.icm,application/vnd.iccprofile"
                  tabIndex={-1}
                  aria-hidden="true"
                  onChange={onFile}
                  data-testid="print-profile-input"
                />
              </div>
              {/* Two live regions, always there, so a message is announced when it arrives. */}
              <p className={styles.done} role="status">
                {message?.kind === 'done' ? message.text : ''}
              </p>
              <p className={styles.error} role="alert">
                {message?.kind === 'error' ? message.text : ''}
              </p>
              <div className={styles.group}>
                <span id={`${id}-intent`} className={styles.legend}>
                  Colours the printer cannot make
                </span>
                <div role="radiogroup" aria-labelledby={`${id}-intent`} className={styles.radios} onKeyDown={(e) => handleRadioKeys(e, (i) => choice.set({ intent: INTENTS[i]?.id ?? 'fit' }))}>
                  {INTENTS.map((intent, i) => (
                    <button
                      key={intent.id}
                      type="button"
                      role="radio"
                      aria-checked={choice.intent === intent.id}
                      aria-describedby={`${id}-${intent.id}`}
                      tabIndex={radioTabIndex(i, intentIndex)}
                      className={styles.radio}
                      onClick={() => choice.set({ intent: intent.id })}
                    >
                      <span className={styles.dot} aria-hidden />
                      <span>
                        {intent.label}
                        <span id={`${id}-${intent.id}`} className={styles.hint}>
                          {intent.hint}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
              <label className={styles.option}>
                <input type="checkbox" checked={choice.paperWhite} onChange={(e) => choice.set({ paperWhite: e.target.checked })} />
                <span>
                  Show the paper's white and the ink's black
                  <span className={styles.hint}>Off, the paper is the screen's white and the deepest ink the screen's black.</span>
                </span>
              </label>
              <label className={styles.option}>
                <input type="checkbox" checked={choice.warn} onChange={(e) => choice.set({ warn: e.target.checked })} data-testid="print-preview-warn" />
                <span>
                  Mark colours the printer cannot make
                  <span className={styles.hint}>In grey, while the preview is on.</span>
                </span>
              </label>
            </div>
          </Popover>
        )}
      </div>
    </div>
  );
}
