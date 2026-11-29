import type { LensCorrects } from '../../engine/lens';

/** The line under the switch when the photo carries no lens data. */
export const NO_LENS_DATA = 'This photo carries no lens data.';

/** Whether the photo's lens data corrects anything: the switch can apply only then. */
export function offersLensData(corrects: LensCorrects | null): corrects is LensCorrects {
  return corrects !== null && (corrects.distortion || corrects.fringes || corrects.falloff);
}

/** What the photo's lens data corrects, in a sentence ("Corrects distortion and colour fringes."). */
export function lensNote(corrects: LensCorrects | null): string {
  if (!offersLensData(corrects)) return NO_LENS_DATA;
  const parts = [
    ...(corrects.distortion ? ['distortion'] : []),
    ...(corrects.fringes ? ['colour fringes'] : []),
    ...(corrects.falloff ? ['light fall-off'] : []),
  ];
  const last = parts.pop() ?? '';
  return `Corrects ${parts.length > 0 ? `${parts.join(', ')} and ${last}` : last}.`;
}
