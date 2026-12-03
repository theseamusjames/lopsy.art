import type { LoadProgress } from '../../engine/develop-engine';

/** Where opening the photo in the Edit view has got to: what `LoadStatus` shows and `usePhotoEngine` reports. */
export type PhotoLoadStatus =
  | { readonly kind: 'starting' }
  | { readonly kind: 'loading'; readonly progress: LoadProgress | null }
  | { readonly kind: 'ready' }
  | { readonly kind: 'error'; readonly message: string };
