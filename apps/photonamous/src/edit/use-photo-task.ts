import { useCallback, useEffect, useRef } from 'react';

/** Says, when a task's result comes, whether it still belongs on screen. */
export type StillCurrent = () => boolean;

/**
 * Work that answers later for the photo on show (a spot's source search, a
 * picked sample, Auto, a press's read): its result belongs to that photo.
 * Call the returned `begin` as the work starts; the check it returns says,
 * when the result comes, whether that photo is still on show and the view
 * still there. A result whose photo has gone is dropped, never committed to
 * whatever is open by then. The pattern of `use-pixel-readout`.
 */
export function usePhotoTask(photoKey: string): () => StillCurrent {
  // Counts the photos shown: a photo shown, left and shown again is a new showing, and a task of the first is dropped.
  const showing = useRef({ key: photoKey, count: 0 });
  if (showing.current.key !== photoKey) showing.current = { key: photoKey, count: showing.current.count + 1 };
  const isMounted = useRef(true);
  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);
  return useCallback(() => {
    const asked = showing.current.count;
    return () => isMounted.current && showing.current.count === asked;
  }, []);
}
