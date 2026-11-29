import { useId, type ReactNode } from 'react';
import styles from './SettingsSection.module.css';

interface SettingsSectionProps {
  readonly title: string;
  /** What the group sets; as a function, it is given the heading's id, for a radio group the heading names. */
  readonly children: ReactNode | ((headingId: string) => ReactNode);
  /** The heading's level: 4 under a panel's own title (Settings), 3 straight under a dialog's (Export). */
  readonly level?: 3 | 4;
}

/** One group of settings in a Settings panel or a dialog: a heading and what it sets, divided from the group above. */
export function SettingsSection({ title, children, level = 4 }: SettingsSectionProps) {
  const headingId = useId();
  const Heading = level === 3 ? 'h3' : 'h4';
  return (
    <section className={styles.section} aria-labelledby={headingId}>
      <Heading className={styles.heading} id={headingId}>
        {title}
      </Heading>
      {typeof children === 'function' ? children(headingId) : children}
    </section>
  );
}
