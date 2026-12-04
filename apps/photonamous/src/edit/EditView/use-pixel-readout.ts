import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

/** The readout reads the image under the pointer at most this often. */
const READOUT_MS = 100;

export type Rgb = readonly [number, number, number];

interface Reading {
  readonly key: string;
  readonly rgb: Rgb | null;
}

/** The readout's answer, kept outside React state so only what shows it renders again when it changes. */
export interface ReadoutStore {
  readonly subscribe: (onChange: () => void) => () => void;
  readonly current: () => Reading | null;
}

function sameRgb(a: Rgb | null, b: Rgb | null): boolean {
  return a === b || (a !== null && b !== null && a[0] === b[0] && a[1] === b[1] && a[2] === b[2]);
}

function createReadoutStore(): ReadoutStore & { readonly set: (next: Reading | null) => void } {
  let reading: Reading | null = null;
  const listeners = new Set<() => void>();
  return {
    subscribe: (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    current: () => reading,
    // The same colour for the same photo changes nothing, so nothing renders again.
    set: (next) => {
      if (next === reading || (next && reading && next.key === reading.key && sameRgb(next.rgb, reading.rgb))) return;
      reading = next;
      for (const listener of listeners) listener();
    },
  };
}

/**
 * The rendered colour under the pointer (spec 5.4 Pixel readout). `sample`
 * maps a pointer position (client pixels) to a colour, or null off the
 * image; it runs at most once every READOUT_MS, for wherever the pointer
 * is by then. It answers later on WebGPU, where a read takes a frame or
 * more: one read is out at a time, and an answer that comes after the
 * pointer has left is dropped.
 *
 * `onPointerMove` is for a pointer over the photo with no button down;
 * when a gesture starts (a press for a drag, a pan, a pinch, a crop or a
 * stroke) and during it call `onPointerLeave`: a read still waiting for
 * its time is dropped, so none reaches the engine mid-gesture (#1897), and
 * nothing is read until the pointer hovers again.
 *
 * `sample` may answer `'busy'`: the engine cannot read now without drawing
 * out of the screen's pace. The readout keeps what it shows and asks again
 * READOUT_MS later, while the pointer stays.
 *
 * `photoKey` names the photo on show: a readout is of one photo, so with
 * another one on show (and while it loads) there is none until the pointer
 * reads it, and an answer for the last photo is dropped.
 *
 * The answer is not the Edit view's state: `<PixelReadout store={…}>`
 * subscribes to it, so a new colour renders the readout alone.
 */
export function usePixelReadout(
  sample: (clientX: number, clientY: number) => Promise<Rgb | null | 'busy'>,
  photoKey: string,
): {
  store: ReadoutStore;
  onPointerMove: (clientX: number, clientY: number) => void;
  onPointerLeave: () => void;
} {
  const [store] = useState(createReadoutStore);
  const keyRef = useRef(photoKey);
  keyRef.current = photoKey;
  const pointer = useRef<{ x: number; y: number } | null>(null);
  /** The read waiting for its time; null once it has started. */
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Whether a read is out: one at a time, so reads never pile up. */
  const isReading = useRef(false);
  const sampleRef = useRef(sample);
  sampleRef.current = sample;
  /** Counts pointer leaves and unmounts: an answer to a read started before one is dropped. */
  const generation = useRef(0);

  useEffect(
    () => () => {
      generation.current += 1;
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const read = () => {
    timer.current = null;
    const at = pointer.current;
    if (!at) return;
    const asked = generation.current;
    const key = keyRef.current;
    isReading.current = true;
    sampleRef
      .current(at.x, at.y)
      .catch(() => null)
      .then((rgb) => {
        isReading.current = false;
        if (generation.current !== asked || keyRef.current !== key) return;
        if (rgb !== 'busy') store.set({ key, rgb });
        else if (pointer.current && !timer.current) timer.current = setTimeout(read, READOUT_MS);
      });
  };

  const onPointerMove = (clientX: number, clientY: number) => {
    pointer.current = { x: clientX, y: clientY };
    if (timer.current || isReading.current) return;
    timer.current = setTimeout(read, READOUT_MS);
  };

  const onPointerLeave = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (pointer.current === null && store.current() === null) return;
    pointer.current = null;
    generation.current += 1;
    store.set(null);
  };

  return { store, onPointerMove, onPointerLeave };
}

/** The readout's colour for the photo on show, read from its store. */
export function useReadout(store: ReadoutStore, photoKey: string): Rgb | null {
  const reading = useSyncExternalStore(store.subscribe, store.current);
  return reading?.key === photoKey ? reading.rgb : null;
}
