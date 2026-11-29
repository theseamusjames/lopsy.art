import { useEffect, useState, type RefObject } from 'react';
import styles from './CardDots.module.css';

export interface CardDotsProps {
  /** The row that scrolls sideways. Each of its children is a card, named by its `aria-label` or `data-card-name`. */
  readonly scroller: RefObject<HTMLElement | null>;
  /** What the cards are, as the group's name: "Edit sections". */
  readonly label: string;
}

interface Cards {
  readonly names: readonly string[];
  readonly current: number;
}

const NONE: Cards = { names: [], current: 0 };

function cardsOf(scroller: HTMLElement): HTMLElement[] {
  return [...scroller.children].filter((child): child is HTMLElement => child instanceof HTMLElement && nameOf(child) !== '');
}

function nameOf(card: HTMLElement): string {
  return card.getAttribute('aria-label') ?? card.dataset.cardName ?? '';
}

/** The card most of which is in view; the last one once the row is scrolled to its end, however little of the row it takes. */
function currentCard(scroller: HTMLElement, cards: readonly HTMLElement[]): number {
  if (cards.length === 0) return 0;
  if (scroller.scrollLeft > 0 && scroller.scrollLeft + scroller.clientWidth >= scroller.scrollWidth - 1) return cards.length - 1;
  const view = scroller.getBoundingClientRect();
  let best = 0;
  let bestWidth = 0;
  cards.forEach((card, i) => {
    const r = card.getBoundingClientRect();
    const width = Math.min(r.right, view.right) - Math.max(r.left, view.left);
    if (width > bestWidth + 0.5) {
      best = i;
      bestWidth = width;
    }
  });
  return best;
}

/**
 * A dot for each card of a row that scrolls sideways, so the cards out of
 * view are known to be there: the dot of the card in view is longer, and
 * a press on a dot brings its card into view. Each dot is a button named
 * for its card.
 */
export function CardDots({ scroller, label }: CardDotsProps) {
  const [cards, setCards] = useState<Cards>(NONE);

  useEffect(() => {
    const row = scroller.current;
    if (!row) return;
    const read = () => {
      const all = cardsOf(row);
      const names = all.map(nameOf);
      const current = currentCard(row, all);
      setCards((prev) => (prev.current === current && prev.names.length === names.length && prev.names.every((n, i) => n === names[i]) ? prev : { names, current }));
    };
    read();
    row.addEventListener('scroll', read, { passive: true });
    // Cards come and go (a photo's profile arrives, a section folds), and the row changes size with the window.
    const changes = new MutationObserver(read);
    changes.observe(row, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-label', 'data-open'] });
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read);
    sizes?.observe(row);
    return () => {
      row.removeEventListener('scroll', read);
      changes.disconnect();
      sizes?.disconnect();
    };
  }, [scroller]);

  const show = (index: number) => {
    const row = scroller.current;
    const card = row ? cardsOf(row)[index] : undefined;
    if (!row || !card) return;
    // The row is scrolled, not the card "into view": that would scroll the page's other scrollers too.
    const left = card.getBoundingClientRect().left - row.getBoundingClientRect().left + row.scrollLeft;
    const isCalm = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    row.scrollTo({ left, behavior: isCalm ? 'auto' : 'smooth' });
  };

  if (cards.names.length < 2) return null;
  return (
    <div className={styles.dots} role="group" aria-label={label}>
      {cards.names.map((name, i) => (
        <button key={`${i}:${name}`} type="button" className={styles.dot} aria-label={name} aria-current={i === cards.current ? 'true' : undefined} title={name} onClick={() => show(i)}>
          <span className={styles.mark} />
        </button>
      ))}
    </div>
  );
}
