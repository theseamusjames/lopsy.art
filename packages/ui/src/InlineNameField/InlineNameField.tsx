import { useRef, useState } from 'react';

export interface InlineNameFieldProps {
  /** The name it starts with: the current name, or '' for a new thing. */
  readonly initial: string;
  /** Its name for screen readers ("Album name"). */
  readonly label: string;
  readonly placeholder?: string;
  readonly maxLength?: number;
  /** An empty name is a name (a mask's, which then shows its default); otherwise an empty field changes nothing. */
  readonly isEmptyAllowed?: boolean;
  /** How it looks: the app's own text field style. */
  readonly className?: string;
  /**
   * A new name, trimmed: Enter, or focus leaving the field. Not called for
   * the name it started with. `byKey`: Enter, so the caller may put focus
   * back where the rename began.
   */
  readonly onCommit: (name: string, byKey: boolean) => void;
  /** Nothing to change: Escape, or the name left as it was. */
  readonly onCancel: (byKey: boolean) => void;
}

/**
 * A text field that renames something in place, with one set of rules:
 * it takes focus when it appears; Enter or leaving it keeps the new name;
 * Escape keeps the old one and goes no further (a dialog or view around it
 * stays open). It ends exactly once. Mount it with a `key` per thing it
 * renames.
 */
export function InlineNameField({ initial, label, placeholder, maxLength, isEmptyAllowed = false, className, onCommit, onCancel }: InlineNameFieldProps) {
  const [text, setText] = useState(initial);
  const isDone = useRef(false);

  const finish = (keep: boolean, byKey: boolean) => {
    if (isDone.current) return;
    isDone.current = true;
    const name = text.trim();
    if (!keep || name === initial.trim() || (name === '' && !isEmptyAllowed)) onCancel(byKey);
    else onCommit(name, byKey);
  };

  return (
    <input
      className={className}
      // It appears because the person asked to rename: typing is what comes next.
      autoFocus
      value={text}
      placeholder={placeholder}
      aria-label={label}
      maxLength={maxLength}
      onChange={(e) => setText(e.currentTarget.value)}
      onBlur={() => finish(true, false)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          // The rest of the key press is not for whatever takes focus next (a button it would press).
          e.preventDefault();
          finish(true, true);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          finish(false, true);
        }
      }}
    />
  );
}
