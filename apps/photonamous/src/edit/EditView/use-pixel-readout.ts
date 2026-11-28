import { useEffect, useRef, useState } from 'react';

/** The readout reads the image under the pointer at most this often. */
const READOUT_MS = 100;

export type Rgb = readonly [number, number, number];

/**
 * The rendered colour under the pointer (spec 5.4 Pixel readout). `sample`
 * maps a pointer position (client pixels) to a colour, or null off the
 * image; it runs at most once every READOUT_MS, for wherever the pointer
 * is by then. It answers later on WebGPU, where a read takes a frame or
 * more: one read is out at a time, and an answer that comes after the
 * pointer has left is dropped.
 *
 * `photoKey` names the photo on show: a readout is of one photo, so with
 * another one on show (and while it loads) there is none until the pointer
 * reads it, and an answer for the last photo is dropped.
 */
export function usePixelReadout(sample: (clientX: number, clientY: number) => Promise<Rgb | null>, photoKey: string): {
  readout: Rgb | null;
  onPointerMove: (clientX: number, clientY: number) => void;
  onPointerLeave: () => void;
} {
  const [readoutFor, setReadoutFor] = useState<{ readonly key: string; readonly rgb: Rgb | null } | null>(null);
  const keyRef = useRef(photoKey);
  keyRef.current = photoKey;
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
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
    const at = pointer.current;
    if (!at) {
      timer.current = null;
      return;
    }
    const asked = generation.current;
    const key = keyRef.current;
    // The timer stays set until the read answers, so reads never pile up.
    sampleRef
      .current(at.x, at.y)
      .catch(() => null)
      .then((rgb) => {
        if (generation.current === asked && keyRef.current === key) setReadoutFor({ key, rgb });
      })
      .finally(() => {
        timer.current = null;
      });
  };

  const onPointerMove = (clientX: number, clientY: number) => {
    pointer.current = { x: clientX, y: clientY };
    if (timer.current) return;
    timer.current = setTimeout(read, READOUT_MS);
  };

  const onPointerLeave = () => {
    pointer.current = null;
    generation.current += 1;
    setReadoutFor(null);
  };

  const readout = readoutFor?.key === photoKey ? readoutFor.rgb : null;
  return { readout, onPointerMove, onPointerLeave };
}
