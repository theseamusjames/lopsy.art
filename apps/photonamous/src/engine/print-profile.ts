/**
 * What the engine says of an ICC profile before it is kept for the print
 * preview (`describePrintProfile`, `lopsy_core::icc`): its own name and
 * whether its device is RGB or CMYK. The engine reads the bytes; a file it
 * refuses throws the engine's sentence. Needs the engine's module loaded
 * (the Edit view has it).
 */

import { describePrintProfile } from '@lopsy/engine-web/pkg/lopsy_wasm';
import { parsePrintProfileSummary, type PrintProfileSummary } from './print-profile-summary';

/** Reads a profile's bytes with the engine; throws its sentence when it cannot be used. */
export function describePrintProfileBytes(bytes: Uint8Array): PrintProfileSummary {
  let json: string;
  try {
    json = describePrintProfile(bytes);
  } catch (err) {
    throw new Error(err instanceof Error ? err.message : String(err));
  }
  const summary = parsePrintProfileSummary(json);
  if (!summary) throw new Error('The engine described the profile in a way this page does not understand.');
  return summary;
}
