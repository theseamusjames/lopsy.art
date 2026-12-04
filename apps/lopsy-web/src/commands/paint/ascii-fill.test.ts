// @vitest-environment jsdom
import '../../test/canvas-mock';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AsciiFillOutcome } from '../../app/MenuBar/ascii-fill-actions';
import type { AsciiFillSettings } from '../../filters/ascii-fill';

if (typeof window !== 'undefined' && !window.matchMedia) {
  window.matchMedia = (query: string): MediaQueryList => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  });
}

const engine = { current: {} as unknown };
vi.mock('../../engine-wasm/engine-state', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../engine-wasm/engine-state')>();
  return { ...actual, getEngine: () => engine.current };
});

const fill = vi.hoisted(() => ({ apply: vi.fn<(settings: AsciiFillSettings) => Promise<AsciiFillOutcome>>() }));
vi.mock('../../app/MenuBar/ascii-fill-actions', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../app/MenuBar/ascii-fill-actions')>();
  return { ...actual, applyAsciiFill: fill.apply };
});

const { useEditorStore } = await import('../../app/editor-store');
const { CommandError } = await import('../command');
const { runCommand } = await import('../registry');
const { asciiFillParams } = await import('./ascii-fill');

const FILLED: AsciiFillOutcome = { result: { layerId: 'fill-1', layerName: 'ASCII Fill 1', characters: 42, lines: 6 } };

async function failure(promise: Promise<unknown>): Promise<InstanceType<typeof CommandError>> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(CommandError);
    return error as InstanceType<typeof CommandError>;
  }
  throw new Error('expected a rejection');
}

beforeEach(() => {
  engine.current = null;
  useEditorStore.getState().createDocument(40, 30, false);
  engine.current = {};
  fill.apply.mockReset();
  fill.apply.mockResolvedValue(FILLED);
});

describe('paint.ascii-fill', () => {
  it('fills with the dialog\'s defaults, a new seed, in the synchronous part', async () => {
    const pending = runCommand('paint.ascii-fill');
    expect(fill.apply).toHaveBeenCalledTimes(1);
    const settings = fill.apply.mock.calls[0]?.[0];
    expect(settings).toMatchObject({
      fontFamily: "'Roboto Mono', monospace",
      fontSize: 16,
      characters: '',
      order: 'random',
      traceEdges: false,
    });
    expect(Number.isInteger(settings?.seed)).toBe(true);
    await expect(pending).resolves.toEqual({
      id: 'fill-1',
      name: 'ASCII Fill 1',
      characters: 42,
      lines: 6,
      seed: settings?.seed,
    });
  });

  it('passes the params on as the dialog\'s settings and returns the seed it was given', async () => {
    const result = await runCommand('paint.ascii-fill', {
      font: 'Inter', size: 24, characters: 'AB', order: 'tile', traceEdges: true, seed: 7,
    });
    expect(fill.apply).toHaveBeenCalledWith({
      fontFamily: 'Inter, sans-serif',
      fontSize: 24,
      characters: 'AB',
      order: 'tile',
      traceEdges: true,
      seed: 7,
    });
    expect(result).toMatchObject({ seed: 7 });
  });

  it('rejects a font the catalog does not list, an order it does not know and a size out of range', async () => {
    expect(await failure(runCommand('paint.ascii-fill', { font: 'No Such Face' }))).toMatchObject({
      code: 'invalid',
      message: 'paint.ascii-fill: font must be a font family text.fonts lists, got "No Such Face"',
    });
    expect((await failure(runCommand('paint.ascii-fill', { order: 'sideways' }))).code).toBe('invalid');
    expect((await failure(runCommand('paint.ascii-fill', { size: 2 }))).code).toBe('invalid');
    expect((await failure(runCommand('paint.ascii-fill', { seed: 1.5 }))).code).toBe('invalid');
    expect(fill.apply).not.toHaveBeenCalled();
  });

  it('rejects with the fill\'s reason and its notice when nothing is filled', async () => {
    fill.apply.mockResolvedValue({ refusal: { reason: 'That area is too small for a character at this size: lower Size.', notice: 'info' } });
    expect(await failure(runCommand('paint.ascii-fill'))).toMatchObject({
      code: 'refused',
      message: 'That area is too small for a character at this size: lower Size.',
      notice: 'info',
    });
  });
});

describe('asciiFillParams', () => {
  it('turns the dialog\'s settings into the params that give them back', async () => {
    const settings: AsciiFillSettings = {
      fontFamily: "'Roboto Mono', monospace",
      fontSize: 20,
      characters: 'xyz',
      order: 'repeat',
      traceEdges: true,
      seed: 99,
    };
    await runCommand('paint.ascii-fill', asciiFillParams(settings));
    expect(fill.apply).toHaveBeenCalledWith(settings);
  });
});
