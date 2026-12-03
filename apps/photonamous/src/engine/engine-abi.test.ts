import { describe, expect, it } from 'vitest';
import { ENGINE_ABI, checkEngineAbi } from './engine-abi';
import { loadEngineForTests } from './engine-for-tests';

describe('checkEngineAbi', () => {
  it('accepts its own contract and refuses another', () => {
    expect(() => checkEngineAbi({ engineAbi: () => ENGINE_ABI })).not.toThrow();
    expect(() => checkEngineAbi({ engineAbi: () => ENGINE_ABI + 1 })).toThrow('rebuild the engine');
  });

  it('matches the engine package this app is built against', async () => {
    const engine = await loadEngineForTests();
    expect(() => checkEngineAbi(engine)).not.toThrow();
  });
});
