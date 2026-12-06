import { ArrowDown, ArrowUp } from 'lucide-react';

interface SortArrowProps {
  readonly isDescending: boolean;
  readonly size?: number;
}

/** The order's direction as an arrow, down for descending: on the Order button, the phone's bar and its Order tab. Not read out: the words go beside it. */
export function SortArrow({ isDescending, size = 12 }: SortArrowProps) {
  return isDescending ? <ArrowDown size={size} strokeWidth={2.5} aria-hidden="true" /> : <ArrowUp size={size} strokeWidth={2.5} aria-hidden="true" />;
}
