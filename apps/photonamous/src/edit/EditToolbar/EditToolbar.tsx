import { useId, type ReactNode, type Ref } from 'react';
import { PanelRightClose, PanelRightOpen } from 'lucide-react';
import styles from './EditToolbar.module.css';

/** A button that shows a view of the right-hand column: a group of the Edit panel, the masks, the spot fixes. */
export interface EditTool {
  readonly id: string;
  /** The button's name, and its tooltip unless `title` says more. */
  readonly label: string;
  readonly title?: string;
  readonly icon: ReactNode;
  readonly isDisabled?: boolean;
  /** Something in its view is in use: a dot at its corner, and its name says so. */
  readonly isInUse?: boolean;
}

/** A button after the tools that does something else at once (Edit in Lopsy). */
export interface EditToolbarAction {
  readonly id: string;
  readonly label: string;
  readonly title?: string;
  readonly icon: ReactNode;
  readonly isDisabled?: boolean;
  /** Shown as off and announced as unavailable, but still focusable (while the view is busy). */
  readonly isBusy?: boolean;
  /**
   * Why the action cannot be used for this photo: shown as off and
   * announced as unavailable as `isBusy` is, with this as its tooltip and
   * description, and a press does nothing.
   */
  readonly unavailable?: string;
  /** Called for a press while `unavailable`, which does nothing else: to report the refusal. */
  readonly onUnavailablePress?: () => void;
  readonly onClick: () => void;
}

/** The button at the toolbar's foot that hides the right-hand column, or shows it again. */
export interface ColumnSwitch {
  readonly isHidden: boolean;
  readonly onToggle: () => void;
  /** The button, for focus to come back to when the column hides with focus in it. */
  readonly ref?: Ref<HTMLButtonElement>;
}

export interface EditToolbarProps {
  /** The tools, top to bottom, in blocks with a rule between one block and the next. */
  readonly blocks: readonly (readonly EditTool[])[];
  /** The tool whose view is shown, if any. */
  readonly activeId: string | null;
  /** A tool was pressed: the Edit view shows its view (one already shown stays). */
  readonly onSelect: (id: string) => void;
  /** After the tools, below a rule. */
  readonly actions?: readonly EditToolbarAction[];
  /** At the foot: Hide or Show the right-hand column. */
  readonly column?: ColumnSwitch;
}

/**
 * The Edit view's toolbar, the rail down its right edge: icons only, as
 * Lopsy's panel toolbar is. A tool shows its view in the column beside
 * it and is filled while that view is shown; a dot at its corner says
 * something in its view is in use. The actions after the tools act at
 * once, and the foot's button hides the column, the rail staying with its
 * buttons where they were.
 */
export function EditToolbar({ blocks, activeId, onSelect, actions = [], column }: EditToolbarProps) {
  const filled = blocks.filter((block) => block.length > 0);
  return (
    <div className={styles.toolbar} role="toolbar" aria-label="Tools" aria-orientation="vertical">
      {filled.map((block, i) => (
        <div key={block[0]?.id ?? i} className={styles.block}>
          {i > 0 && <span className={styles.rule} aria-hidden="true" />}
          {block.map((tool) => (
            <button
              key={tool.id}
              type="button"
              className={styles.button}
              aria-label={tool.isInUse ? `${tool.label}, in use` : tool.label}
              aria-pressed={tool.id === activeId}
              title={tool.title ?? tool.label}
              disabled={tool.isDisabled}
              data-tool={tool.id}
              onClick={() => onSelect(tool.id)}
            >
              {tool.icon}
              {tool.isInUse && <span className={styles.dot} aria-hidden="true" />}
            </button>
          ))}
        </div>
      ))}
      {actions.length > 0 && (
        <div className={styles.block}>
          {filled.length > 0 && <span className={styles.rule} aria-hidden="true" />}
          {actions.map((action) => (
            <ActionButton key={action.id} action={action} />
          ))}
        </div>
      )}
      {column && (
        <>
          <span className={styles.spacer} />
          <button
            ref={column.ref}
            type="button"
            className={styles.button}
            aria-label={column.isHidden ? 'Show the right column' : 'Hide the right column'}
            title={column.isHidden ? 'Show the histogram and tools (P)' : 'Hide the histogram and tools (P)'}
            aria-keyshortcuts="P"
            data-tool="column"
            onClick={column.onToggle}
          >
            {column.isHidden ? <PanelRightOpen size={16} aria-hidden /> : <PanelRightClose size={16} aria-hidden />}
          </button>
        </>
      )}
    </div>
  );
}

function ActionButton({ action }: { readonly action: EditToolbarAction }) {
  const reasonId = useId();
  const isUnavailable = action.unavailable !== undefined;
  return (
    <button
      type="button"
      className={styles.button}
      aria-label={action.label}
      title={action.unavailable ?? action.title ?? action.label}
      disabled={action.isDisabled}
      aria-disabled={action.isBusy || isUnavailable || undefined}
      aria-describedby={isUnavailable ? reasonId : undefined}
      onClick={isUnavailable ? action.onUnavailablePress : action.onClick}
    >
      {action.icon}
      {isUnavailable && (
        <span id={reasonId} hidden>
          {action.unavailable}
        </span>
      )}
    </button>
  );
}
