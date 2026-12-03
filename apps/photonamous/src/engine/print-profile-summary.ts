/** What the engine says of an ICC profile (`describePrintProfile`), as print-profile.ts reads it. */

export interface PrintProfileSummary {
  /** The profile's description; empty when it has none. */
  readonly description: string;
  readonly device: 'rgb' | 'cmyk';
  /** 'output' for a printer's profile; 'display', 'input' or 'colour space' for others, which can be previewed too. */
  readonly class: string;
  readonly version: string;
  readonly hasPerceptual: boolean;
  readonly hasGamutTag: boolean;
  readonly isMatrix: boolean;
}

/** The summary of a JSON answer, or null when it is not one. */
export function parsePrintProfileSummary(json: string): PrintProfileSummary | null {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v['description'] !== 'string' || (v['device'] !== 'rgb' && v['device'] !== 'cmyk')) return null;
  if (typeof v['class'] !== 'string' || typeof v['version'] !== 'string') return null;
  return {
    description: v['description'],
    device: v['device'],
    class: v['class'],
    version: v['version'],
    hasPerceptual: v['hasPerceptual'] === true,
    hasGamutTag: v['hasGamutTag'] === true,
    isMatrix: v['isMatrix'] === true,
  };
}
