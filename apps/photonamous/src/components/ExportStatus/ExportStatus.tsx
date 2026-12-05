import { useEffect, useRef, useSyncExternalStore } from 'react';
import { Check, CircleStop, TriangleAlert, X } from 'lucide-react';
import { IconButton } from '@lopsy/ui/IconButton';
import { StatusDivider } from '@lopsy/ui/StatusBar';
import { useExportProgress } from '../../app/hooks';
import { useUi } from '../../app/store';
import { exportStatusWords, type ExportStatusWords } from './export-status-text';
import styles from './ExportStatus.module.css';

/** How long the note of an export that ended well stays, once the page is in view; stopped and failed ones stay until seen. */
export const DONE_SHOWN_MS = 10_000;

export interface ExportStatusNoteProps {
  readonly words: ExportStatusWords;
  /** Opens the Export dialog on the export. */
  readonly onOpen: () => void;
  /** Puts away the note of an export that has ended. */
  readonly onDismiss: () => void;
  /** In the DOM but not shown (the Export dialog is open and says the same), so focus can come back to it. */
  readonly isHidden?: boolean;
  /** `bar`: the status bar's item, with a divider after it; `header`: a phone's header, in brief (the name says it in full). */
  readonly variant?: 'bar' | 'header';
}

const ICONS = {
  done: <Check size={12} aria-hidden />,
  failed: <TriangleAlert size={12} aria-hidden />,
  stopped: <CircleStop size={12} aria-hidden />,
} as const;

/**
 * The export, from plain values (Storybook, tests): a button that says how
 * it stands and opens the dialog on it, and once it has ended, a button
 * that puts the note away. While it runs, a small bar fills as photos are
 * done; the words keep the width of the widest count, so the bar does not
 * move as the count goes up.
 */
export function ExportStatusNote({ words, onOpen, onDismiss, isHidden = false, variant = 'bar' }: ExportStatusNoteProps) {
  const isRunning = words.kind === 'running';
  const isBrief = variant === 'header';
  return (
    <span className={styles.note} data-variant={variant} data-kind={words.kind} hidden={isHidden} data-testid="status-export">
      <button type="button" className={styles.open} aria-label={words.name} title={words.name} onClick={onOpen} data-testid="status-export-open">
        {isRunning ? (
          <span className={styles.track} aria-hidden="true">
            <span className={styles.fill} style={{ transform: `scaleX(${words.fraction})` }} />
          </span>
        ) : (
          <span className={styles.icon}>{ICONS[words.kind]}</span>
        )}
        {/* The widest count holds the room; the words shown sit over it. */}
        <span className={styles.words} aria-hidden="true">
          <span className={styles.room}>{isBrief ? words.briefWidest : words.widest}</span>
          <span className={styles.shown} data-testid="status-export-words">
            {isBrief ? words.brief : words.shown}
          </span>
        </span>
      </button>
      {!isRunning && <IconButton size={24} label="Dismiss the export’s note" icon={<X size={12} aria-hidden />} onClick={onDismiss} data-testid="status-export-dismiss" />}
      {variant === 'bar' && <StatusDivider />}
    </span>
  );
}

/**
 * The export under way, or how the last one ended until that has been
 * seen, wherever the Export dialog is closed: in the status bar, and in a
 * phone's header, which has no status bar. Hidden while the dialog is open,
 * which shows the same. Its end is said once to a screen reader, only when
 * the dialog is closed (the dialog says it otherwise); its start is the
 * dialog's to say. An export that ended well puts its note away after
 * `DONE_SHOWN_MS` in view; a stopped or failed one waits to be seen.
 */
export function ExportStatus({ variant = 'bar' }: { readonly variant?: 'bar' | 'header' }) {
  const { words, isNoted, isShown } = useExportNote();
  const openDialog = useUi((s) => s.openDialog);
  const markSeen = useUi((s) => s.markExportOutcomeSeen);
  const ref = useRef<HTMLSpanElement>(null);

  // Gone by itself only after an export that ended well, counted while the page is in view, and never from under the pointer or focus.
  const goesAway = isShown && words?.kind === 'done';
  useEffect(() => {
    if (!goesAway) return;
    let timer: number | undefined;
    const arm = () => {
      if (document.hidden || timer !== undefined) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        const note = ref.current;
        if (note && (note.matches(':hover') || note.contains(document.activeElement))) arm();
        else markSeen();
      }, DONE_SHOWN_MS);
    };
    arm();
    document.addEventListener('visibilitychange', arm);
    return () => {
      document.removeEventListener('visibilitychange', arm);
      window.clearTimeout(timer);
    };
  }, [goesAway, markSeen]);

  return (
    <span ref={ref} className={styles.frame}>
      <span className="sr-only" role="status" data-testid="status-export-spoken">
        {isShown && words ? words.spoken : ''}
      </span>
      {isNoted && words && <ExportStatusNote words={words} isHidden={!isShown} variant={variant} onOpen={() => openDialog('export')} onDismiss={markSeen} />}
    </span>
  );
}

/**
 * The note's state: the export's words; whether there is a note (an export
 * running, or one whose end has not been seen); whether it is shown (the
 * Export dialog is closed). For the header too, which makes room for it.
 */
export function useExportNote(): { readonly words: ExportStatusWords | null; readonly isNoted: boolean; readonly isShown: boolean } {
  const progress = useExportProgress(useUi((s) => s.exportJob));
  const destination = useUi((s) => s.exportAsked?.destination ?? null);
  const isSeen = useUi((s) => s.exportOutcomeSeen);
  const isDialogOpen = useUi((s) => s.dialog?.kind === 'export');
  const words = progress ? exportStatusWords(progress, destination) : null;
  const isNoted = words !== null && (words.kind === 'running' || !isSeen);
  return { words, isNoted, isShown: isNoted && !isDialogOpen };
}

const noSubscribe = () => () => {};

/**
 * Whether the note is shown, for the phone's header, which makes room for
 * it: changes only when the export starts, ends or is seen, so the header
 * is not drawn again for every photo.
 */
export function useIsExportNoteShown(): boolean {
  const job = useUi((s) => s.exportJob);
  const isSeen = useUi((s) => s.exportOutcomeSeen);
  const isDialogOpen = useUi((s) => s.dialog?.kind === 'export');
  const isFinished = useSyncExternalStore(job ? (l) => job.subscribe(l) : noSubscribe, () => job?.getProgress().finished ?? null);
  return isFinished !== null && (!isFinished || !isSeen) && !isDialogOpen;
}
