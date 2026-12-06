import { create } from 'zustand';

/**
 * Where the grid is among its sections, for what sits outside it: the
 * phone's jump chips (GroupChips) mark the section in view and ask the grid
 * to scroll to another. The grid (PhotoGrid) writes `inView` as it scrolls,
 * only when the section changes, and answers `jump`.
 */
interface GridPlace {
  /** The key (`ItemGroup.key`) of the section at the top of the grid, whose header is pinned there; null when the grid shows no sections. */
  readonly inView: string | null;
  /** The section the grid is asked to scroll to, its header at the top; `n` makes asking for the same section again a new request. */
  readonly jump: { readonly key: string; readonly n: number } | null;
  setInView(key: string | null): void;
  jumpTo(key: string): void;
}

export const useGridPlace = create<GridPlace>()((set) => ({
  inView: null,
  jump: null,
  setInView: (inView) => set((s) => (s.inView === inView ? {} : { inView })),
  jumpTo: (key) => set((s) => ({ jump: { key, n: (s.jump?.n ?? 0) + 1 } })),
}));
