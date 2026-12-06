import { useId, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, Eye, EyeOff, Star } from 'lucide-react';
import styles from './EditSection.module.css';

/** A tool's star: a copy of the tool kept in Starred (stars.ts). */
export interface SectionStar {
  readonly isStarred: boolean;
  readonly onToggle: () => void;
}

/** A section's eye: the photo shown without the section, the edit unchanged. */
export interface SectionHide {
  readonly isHidden: boolean;
  /** The eye can't be pressed now (the photo is loading, or Before is on). */
  readonly isDisabled: boolean;
  readonly onToggle: () => void;
}

export interface EditSectionProps {
  readonly title: string;
  readonly isOpen: boolean;
  readonly onToggle: () => void;
  /** The section's controls are not all at their defaults: said with a dot beside the title, so a folded section shows it is in use. */
  readonly isChanged: boolean;
  /** Buttons at the right of the heading (Auto, Reset): there folded or open. */
  readonly actions?: ReactNode;
  /** Shows the eye after the heading's buttons. */
  readonly hide?: SectionHide | undefined;
  /** Shows the star, the heading's last button. */
  readonly star?: SectionStar | undefined;
  /** Why the tool does nothing for this photo ("RAW photos only"): said in the heading in place of its buttons, the tool dimmed and not opened. */
  readonly unavailable?: string | null | undefined;
  /** A copy unstarred from inside Starred, still in its place until Starred is next opened: dimmed. */
  readonly isLeaving?: boolean;
  /** A button beside the name (a mask's Rename). With one, the heading's button is as wide as the name, not the row. */
  readonly titleAction?: ReactNode;
  /** In place of the heading's button while the name is being typed. */
  readonly titleEditor?: ReactNode;
  /** What the row is, said after its name in muted words that are not a control (a spot's Heal or Clone); part of the heading's name ("Spot 1, Heal"). */
  readonly detail?: string | undefined;
  /** One row of a list that is the selected one (a spot in Spot fixes): its heading filled, and said so. */
  readonly isSelected?: boolean;
  /** Data attributes for the heading's button, so its owner can find it to focus. */
  readonly toggleData?: Readonly<Record<`data-${string}`, string>> | undefined;
  readonly children: ReactNode;
}

/** What a tool's heading takes beyond its own buttons: its star, and how a copy in Starred shows. */
export type ToolHeading = Pick<EditSectionProps, 'star' | 'unavailable' | 'isLeaving'>;

/**
 * One section of the Edit panel, folded to its heading until it is opened,
 * as an effect of a group is in Lopsy: an arrow, the name, and its buttons.
 * The controls are rendered only while it is open. Any number can be open
 * at once (`open-sections.ts`). Its eye shows the photo without the section, as an
 * effect's eye does in Lopsy; the heading says so while it is hidden.
 */
export function EditSection({ title, isOpen: isOpenAsked, onToggle, isChanged, actions, hide, star, unavailable, isLeaving = false, detail, isSelected = false, titleAction, titleEditor, toggleData, children }: EditSectionProps) {
  const bodyId = useId();
  const isHidden = hide?.isHidden ?? false;
  const isUnavailable = unavailable !== null && unavailable !== undefined;
  const isOpen = isOpenAsked && !isUnavailable;
  return (
    <section
      className={styles.section}
      aria-label={title}
      data-open={isOpen}
      data-in-use={isChanged}
      data-hidden={isHidden}
      data-unavailable={isUnavailable || undefined}
      data-leaving={isLeaving || undefined}
      data-selected={isSelected || undefined}
    >
      <header className={styles.header} data-beside={titleAction && !titleEditor ? true : undefined}>
        <h2 className={styles.heading}>
          {titleEditor ?? (
            <button
              type="button"
              className={styles.toggle}
              aria-expanded={isUnavailable ? undefined : isOpen}
              aria-controls={isOpen ? bodyId : undefined}
              disabled={isUnavailable}
              onClick={onToggle}
              {...toggleData}
            >
              {isOpen ? <ChevronDown size={12} aria-hidden /> : <ChevronRight size={12} aria-hidden />}
              {/* The name comes from the words shown, a comma between them for a screen reader ("Spot 1, Heal"). */}
              <span>
                {title}
                {detail && <span className="sr-only">,</span>}
              </span>
              {detail && <span className={styles.detail}>{detail}</span>}
              {isChanged && !isUnavailable && <span className={styles.changed} aria-hidden="true" title="In use: not at its defaults" />}
            </button>
          )}
          {/* Said with the heading, outside the button, whose name stays the section's. */}
          {isChanged && !isUnavailable && <span className="sr-only">, in use</span>}
          {isHidden && <span className="sr-only">, hidden</span>}
          {isSelected && <span className="sr-only">, selected</span>}
        </h2>
        {/* Beside the heading, not in it: the heading's name stays the section's. */}
        {!titleEditor && titleAction}
        {(actions || hide || star || isUnavailable) && (
          <div className={styles.actions}>
            {isUnavailable && <span className={styles.why}>{unavailable}</span>}
            {!isUnavailable && actions}
            {!isUnavailable && hide && (
              <button
                type="button"
                className={styles.eye}
                aria-label={`Hide ${title}`}
                aria-pressed={isHidden}
                title={isHidden ? `Show ${title} again` : `Hide ${title}: see the photo without it`}
                disabled={hide.isDisabled}
                onClick={hide.onToggle}
              >
                {isHidden ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
              </button>
            )}
            {star && (
              <button
                type="button"
                className={styles.star}
                aria-label={`Star ${title}`}
                aria-pressed={star.isStarred}
                title={star.isStarred ? `Unstar ${title}` : `Star ${title}`}
                onClick={star.onToggle}
              >
                <Star size={14} aria-hidden />
              </button>
            )}
          </div>
        )}
      </header>
      {isOpen && (
        <div id={bodyId} className={styles.body}>
          {children}
        </div>
      )}
    </section>
  );
}
