import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, LogIn, TriangleAlert, X } from 'lucide-react';
import { useImportProgress, useLibrarySelector } from '../../app/hooks';
import { isHiddenPairHalf } from '../../library/asset-query';
import { useUi } from '../../app/store';
import { getBackend } from '../../app/backend-registry';
import { showToast } from '../../app/toasts';
import { endedCleanly, estimateLeft, importHeadline, importStats, signInHeadline } from '../../import/import-progress';
import { plural } from '../../import/import-summary';
import type { ImportJob } from '@lopsy/photos-core/import/types';
import { Button } from '../Button/Button';
import { IconButton } from '../IconButton/IconButton';
import { announceImport, type Announced, type ImportFacts } from './import-announcer';
import { importFileErrors } from '../../app/file-error-events';
import { track } from '../../app/track';
import { refreshInterruptedImport } from '../../import/interrupted-refresh';
import { reconnect, useReconnecting } from '../../app/reconnect';
import styles from './ImportStrip.module.css';

/** Pause and Stop, told apart where they are pressed. */
const PAUSE_WORDS = 'Pause: the photos not imported yet wait on this device, and Resume carries on, after a reload too';
const STOP_WORDS = 'Stop: the photos not imported yet are left out; those imported stay';

/** The imports whose refused files have been reported: once each, when it ends. */
const reportedJobs = new WeakSet<ImportJob>();

/**
 * The progress strip while an import runs. An import that ends cleanly
 * leaves it: its outcome is a toast, held while hovered or focused. Any
 * other end keeps the strip, with Retry or Resume and what failed, until
 * it is dismissed.
 */
export function ImportStrip() {
  const job = useUi((s) => s.importJob);
  const setImportJob = useUi((s) => s.setImportJob);
  const progress = useImportProgress(job);
  const [showFailures, setShowFailures] = useState(false);
  const started = useRef(Date.now());
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    started.current = Date.now();
    setShowFailures(false);
  }, [job]);

  // One clock for the whole run: restarted on every progress change, a busy import's would never tick.
  const running = progress !== null && !progress.finished;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);

  const resume = () => {
    const session = useUi.getState().connection?.session;
    if (!session) return;
    getBackend()
      .resumeImports(session)
      .then((next) => setImportJob(next))
      .catch((error: unknown) => console.warn('The import could not be resumed', error));
  };

  // Waiting for sign-in: the header's Reconnect, offered here too (one press serves both). The click is the gesture that
  // opens Google's window; the job hears of the new token itself and carries on, with nothing to pick again.
  const reconnecting = useReconnecting();

  // An import that ends may finish an interrupted one (the same files chosen again): its summary is read again.
  const ended = progress?.finished === true;
  useEffect(() => {
    const session = useUi.getState().connection?.session;
    if (ended && session) refreshInterruptedImport(session);
  }, [job, ended]);

  const stats = useMemo(() => (progress ? importStats(progress) : null), [progress]);
  // The files the import refused (it lists them under "could not be imported"), reported once it ends, one event per reason.
  useEffect(() => {
    if (!job || !progress?.finished || reportedJobs.has(job)) return;
    reportedJobs.add(job);
    for (const error of importFileErrors(progress.items)) track.error(error);
  }, [job, progress]);
  const assets = useLibrarySelector((v) => v.assets);
  // The JPEG half of a RAW+JPEG pair is a file but not a photo of its own: count photos as the grid does.
  const pairHalves = useMemo(
    () =>
      progress?.finished
        ? progress.items.filter((item) => {
            const asset = item.state === 'done' && item.assetId !== null ? assets.get(item.assetId) : undefined;
            return asset !== undefined && isHiddenPairHalf(asset, assets);
          }).length
        : 0,
    [progress, assets],
  );
  const facts = useMemo<ImportFacts | null>(
    () =>
      progress && stats
        ? {
            total: stats.total,
            settled: stats.settled,
            fraction: stats.fraction,
            finished: progress.finished,
            failed: stats.failed.length,
            added: stats.done - pairHalves,
            skipped: stats.duplicates,
            waiting: stats.waiting.length,
            paused: stats.paused,
            stopped: stats.stopped,
            needsSignIn: progress.needsSignIn === true,
          }
        : null,
    [progress, stats, pairHalves],
  );
  const isClean = facts !== null && endedCleanly(facts);
  const needsSignIn = progress?.needsSignIn === true && !progress.finished;
  const headline = progress && stats ? (needsSignIn ? signInHeadline(stats) : importHeadline(progress, stats, pairHalves)) : null;
  // The strip changes every second; a screen reader hears the start, each quarter and the end (import-announcer).
  // Worked out while rendering, not in an effect: an effect setting it after every progress render would leave
  // each of those commits with a render to do, and a fast import's run of notifications would pass React's
  // nested-update limit (error 185, thrown from the import's own listener call).
  const [said, setSaid] = useState<{ job: ImportJob; announced: Announced } | null>(null);
  const before = said !== null && said.job === job ? said.announced : null;
  const announced = job && facts ? announceImport(before, facts) : null;
  if (announced !== (said?.announced ?? null)) setSaid(job && announced ? { job, announced } : null);
  // A clean end needs no row of its own: its outcome becomes a toast (which says it to a screen reader) and the strip goes.
  useEffect(() => {
    if (!job || !isClean || headline === null) return;
    showToast(headline);
    if (useUi.getState().importJob === job) setImportJob(null);
  }, [job, isClean, headline, setImportJob]);
  const voice = (
    <>
      <p className={styles.visuallyHidden} role="status">
        {said?.announced.polite ?? ''}
      </p>
      <p className={styles.visuallyHidden} role="alert">
        {said?.announced.alert ?? ''}
      </p>
    </>
  );

  if (!job || !progress || !stats || isClean) return voice;

  const left = progress.finished || needsSignIn ? null : estimateLeft(stats, now - started.current);
  const stopped = progress.stopped === true;
  const paused = progress.finished && stats.paused > 0 && !stopped;
  const waiting = stats.waiting.length;

  return (
    <>
      {voice}
      <section className={styles.strip} aria-label="Import">
        <div className={styles.row}>
          {progress.finished && !paused && !stopped && waiting === 0 && <Check size={16} className={styles.ok} />}
          {needsSignIn && <LogIn size={16} className={styles.warn} aria-hidden />}
          <span className={styles.headline}>{headline}</span>
          {left && <span className={styles.muted}>{left}</span>}
          {waiting > 0 && (
            <Button size="sm" variant="ghost" onClick={() => setShowFailures((s) => !s)}>
              <span className={styles.warn}>{plural(waiting, 'photo')} waiting to retry</span>
            </Button>
          )}
          {stats.failed.length > 0 && (
            <Button size="sm" variant="ghost" onClick={() => setShowFailures((s) => !s)}>
              <TriangleAlert size={14} className={styles.bad} />
              {plural(stats.failed.length, 'photo')} could not be imported
            </Button>
          )}
          <span className={styles.spacer} />
          {/* Two slots, the second always a Button where Stop is, so the button pressed keeps focus as it says "Stopping…", then Dismiss. */}
          {stopped ? null : paused ? (
            <Button size="sm" variant="primary" onClick={resume}>
              Resume
            </Button>
          ) : progress.finished && waiting > 0 ? (
            <Button size="sm" variant="primary" onClick={resume}>
              Retry
            </Button>
          ) : progress.finished ? null : needsSignIn ? (
            <Button size="sm" variant="primary" aria-disabled={reconnecting} onClick={reconnect}>
              Reconnect Google Drive
            </Button>
          ) : (
            <Button size="sm" onClick={() => job.pause()} title={PAUSE_WORDS}>
              Pause
            </Button>
          )}
          {stopped ? (
            <Button
              size="sm"
              variant="ghost"
              aria-disabled={!progress.finished}
              onClick={progress.finished ? () => setImportJob(null) : undefined}
            >
              {progress.finished ? 'Dismiss' : 'Stopping…'}
            </Button>
          ) : !progress.finished || paused ? (
            <Button size="sm" variant="ghost" onClick={() => job.cancel()} title={STOP_WORDS}>
              Stop
            </Button>
          ) : waiting > 0 ? null : (
            <IconButton size="sm" label="Dismiss" icon={<X size={14} />} onClick={() => setImportJob(null)} />
          )}
        </div>
        {!progress.finished && (
          <div
            className={styles.bar}
            role="progressbar"
            aria-label="Import"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(stats.fraction * 100)}
          >
            <span className={styles.fill} style={{ '--fraction': `${stats.fraction * 100}%` } as React.CSSProperties} />
          </div>
        )}
        {showFailures && (
          <ul className={styles.failures}>
            {[...stats.waiting, ...stats.failed].map((f) => (
              <li key={f.id}>
                <span className={styles.file}>{f.fileName}</span>
                <span className={styles.muted}>{f.error ?? 'Failed'}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
