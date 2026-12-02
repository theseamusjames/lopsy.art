import type { LensCorrects } from '../../engine/lens';

/** The line under the switch when the photo carries no lens data. */
export const NO_LENS_DATA = 'This photo carries no lens data.';

/** Whether the photo's lens data corrects anything: the switch can apply only then. */
export function offersLensData(corrects: LensCorrects | null): corrects is LensCorrects {
  return corrects !== null && (corrects.distortion || corrects.fringes || corrects.falloff);
}

function listed(corrects: LensCorrects): string {
  const parts = [
    ...(corrects.distortion ? ['distortion'] : []),
    ...(corrects.fringes ? ['colour fringes'] : []),
    ...(corrects.falloff ? ['light fall-off'] : []),
  ];
  const last = parts.pop() ?? '';
  return parts.length > 0 ? `${parts.join(', ')} and ${last}` : last;
}

/**
 * What the photo's lens data corrects, in a sentence ("Corrects distortion
 * and colour fringes."). `cameraHad` is given while the switch is as the
 * photo opened and the file says which corrections its camera had on: when
 * that is not all of them, a second sentence says what is in use and why
 * ("Only colour fringes are in use, as the camera had it.").
 */
export function lensNote(corrects: LensCorrects | null, cameraHad?: LensCorrects | null): string {
  if (!offersLensData(corrects)) return NO_LENS_DATA;
  const what = `Corrects ${listed(corrects)}.`;
  if (!cameraHad) return what;
  const used: LensCorrects = { distortion: corrects.distortion && cameraHad.distortion, fringes: corrects.fringes && cameraHad.fringes, falloff: corrects.falloff && cameraHad.falloff };
  if (used.distortion === corrects.distortion && used.fringes === corrects.fringes && used.falloff === corrects.falloff) return what;
  if (!offersLensData(used)) return `${what} Not in use, as the camera had it.`;
  const name = listed(used);
  // "colour fringes are", "distortion is".
  const isPlural = name.includes(' and ') || name.endsWith('s');
  return `${what} Only ${name} ${isPlural ? 'are' : 'is'} in use, as the camera had it.`;
}
