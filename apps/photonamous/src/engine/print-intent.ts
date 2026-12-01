/**
 * How the print preview brings in colours the printer cannot make: fitted
 * in smoothly (the profile's perceptual table) or clipped, every colour it
 * can make kept exact (the colorimetric table). The engine's codes are
 * ICC rendering intents, 0 and 1 (`setPrintPreview`).
 */
export type PrintIntent = 'fit' | 'clip';

export const PRINT_INTENT_CODES: Readonly<Record<PrintIntent, number>> = { fit: 0, clip: 1 };
