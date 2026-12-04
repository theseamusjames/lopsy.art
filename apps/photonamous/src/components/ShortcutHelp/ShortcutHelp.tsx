import { formatChord, LIBRARY_CONTEXTS, shortcutGroups, type ShortcutContext } from '../../shortcuts/registry';
import { isMac } from '../../app/hooks';
import styles from './ShortcutHelp.module.css';

interface ShortcutHelpProps {
  /** The views whose shortcuts it lists: the library's by default. */
  readonly contexts?: readonly ShortcutContext[];
}

/** The views' shortcuts, listed from the registry, in a list that scrolls and so takes focus (arrows and Page Up/Down scroll it). */
export function ShortcutHelp({ contexts = LIBRARY_CONTEXTS }: ShortcutHelpProps) {
  return (
    <div className={styles.help} role="region" aria-label="Shortcut list" tabIndex={0}>
      {shortcutGroups(contexts).map(({ group, items }) => (
        <section key={group} className={styles.group}>
          <h3 className={styles.heading}>{group}</h3>
          <dl className={styles.list}>
            {items.map((s) => (
              <div key={s.id} className={styles.row}>
                <dt className={styles.keys}>
                  {s.chords.map((c) => (
                    <kbd key={formatChord(c, isMac)} className={styles.kbd}>
                      {formatChord(c, isMac)}
                    </kbd>
                  ))}
                </dt>
                <dd>{s.description}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
