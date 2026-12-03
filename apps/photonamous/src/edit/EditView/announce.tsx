/**
 * What the Edit view says (WCAG 4.1.3): polite news for screen readers, and
 * problems, which also show over the photo. One announcer per Edit view;
 * its tools and panels say what they did through `announce`, and what
 * changes by itself (the photo ready, the full size loading, a tool asking
 * for a click) is said here, once.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { PhotoToolKind } from '../photo-tool';
import styles from './EditView.module.css';

export interface Message {
  readonly id: number;
  readonly text: string;
}

export interface Announcer {
  /** The latest news, for the status region; a new id says it again. */
  readonly news: Message | null;
  /** The problem on show, if any. */
  readonly problem: Message | null;
  readonly announce: (text: string) => void;
  readonly reportProblem: (text: string) => void;
  readonly dismissProblem: () => void;
}

/** The announcer of one Edit view. A problem is the photo's: another photo (`photoId`) starts without one. */
export function useAnnouncer(photoId: string): Announcer {
  const messageId = useRef(0);
  const [news, setNews] = useState<Message | null>(null);
  const [problem, setProblem] = useState<Message | null>(null);
  const announce = useCallback((text: string) => setNews({ id: ++messageId.current, text }), []);
  const reportProblem = useCallback((text: string) => setProblem({ id: ++messageId.current, text }), []);
  const dismissProblem = useCallback(() => setProblem(null), []);
  useEffect(() => {
    setProblem(null);
  }, [photoId]);
  return { news, problem, announce, reportProblem, dismissProblem };
}

/** The screen reader's status region: each new message read once. */
export function EditNews({ news }: { readonly news: Message | null }) {
  return (
    <p className="sr-only" role="status" data-testid="edit-status">
      {news && <span key={news.id}>{news.text}</span>}
    </p>
  );
}

/** The problem over the photo, until dismissed or the next photo. */
export function EditProblem({ problem, onDismiss }: { readonly problem: Message | null; readonly onDismiss: () => void }) {
  if (!problem) return null;
  return (
    <div key={problem.id} className={styles.problem} role="alert" data-testid="edit-problem">
      <span>{problem.text}</span>
      <button type="button" className={styles.iconButton} aria-label="Dismiss" onClick={onDismiss}>
        <X size={14} aria-hidden />
      </button>
    </div>
  );
}

/** What a tool over the photo asks for as it opens, and how to do the same by keyboard. */
export const TOOL_PROMPTS: Readonly<Partial<Record<PhotoToolKind, string>>> = {
  pickWhiteBalance: 'Click something in the photo that should be neutral grey, or press Escape. Temperature and Tint set the white balance by keyboard.',
  pickFringe: 'Click a purple or green fringe in the photo, or press Escape. The hue sliders set it by keyboard.',
  level: 'Draw along something in the photo that should be level, or press Escape. The Angle slider straightens by keyboard.',
  guides:
    'Draw two lines along things in the photo that should be upright, two along things that should be level, or both, then press Apply or Enter; Escape cancels. The Vertical, Horizontal and Angle sliders do the same by keyboard.',
};

/** Says the open tool's prompt once as it opens. */
export function useToolPrompt(kind: PhotoToolKind, announce: (text: string) => void): void {
  useEffect(() => {
    const prompt = TOOL_PROMPTS[kind];
    if (prompt) announce(prompt);
  }, [kind, announce]);
}

export interface LoadNews {
  readonly fileName: string;
  readonly assetId: string;
  readonly isReady: boolean;
  readonly isLoadingFull: boolean;
  readonly isLoadingDetail: boolean;
  /** Why the photo is shown below its own size, if it is. */
  readonly sizeNote: string | null;
}

/** What the photo's loading does by itself, said once: ready, the full size loading and in, why it is shown smaller, the first detail load. */
export function useLoadNews({ fileName, assetId, isReady, isLoadingFull, isLoadingDetail, sizeNote }: LoadNews, announce: (text: string) => void): void {
  const wasReady = useRef(false);
  useEffect(() => {
    if (isReady && !wasReady.current) announce(`${fileName} is ready to edit`);
    wasReady.current = isReady;
  }, [isReady, fileName, announce]);

  const wasLoadingFull = useRef(false);
  // The size note is said once for each photo; the load's end says it in place of "Full resolution loaded".
  const saidSizeNote = useRef<string | null>(null);
  useEffect(() => {
    if (isLoadingFull && !wasLoadingFull.current) announce('Loading full resolution…');
    else if (!isLoadingFull && wasLoadingFull.current) {
      announce(sizeNote ?? 'Full resolution loaded');
      if (sizeNote) saidSizeNote.current = sizeNote;
    }
    wasLoadingFull.current = isLoadingFull;
  }, [isLoadingFull, announce, sizeNote]);

  useEffect(() => {
    if (sizeNote && saidSizeNote.current !== sizeNote) announce(sizeNote);
    saidSizeNote.current = sizeNote;
  }, [sizeNote, announce]);

  // The detail's first load for a photo is said; later ones, on each pan, show the badge only.
  const saidDetailFor = useRef<string | null>(null);
  useEffect(() => {
    if (!isLoadingDetail || saidDetailFor.current === assetId) return;
    saidDetailFor.current = assetId;
    announce('Loading full resolution…');
  }, [isLoadingDetail, assetId, announce]);
}
