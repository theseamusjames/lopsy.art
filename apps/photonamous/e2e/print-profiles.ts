import { fileURLToPath } from 'node:url';

/**
 * A SYNTHETIC printer profile for the print preview's tests: an invented
 * printer whose prints have half the chroma of sRGB, on a warm paper,
 * written by the engine's own tests (`engine/core/tests/support/synthetic_icc.rs`;
 * `the_e2e_fixture_is_the_synthetic_printer` keeps this file the writer's).
 * It describes no real printer or paper.
 */
export const SYNTHETIC_PRINT_PROFILE = fileURLToPath(new URL('./fixtures/synthetic-print.icc', import.meta.url));
