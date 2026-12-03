import { describe, it, expect } from 'vitest';
import { MAX_RAW_WORKERS, MIN_RAW_BANDS, rawBandCount, rawWorkerCount, SMALL_DEVICE_WORKERS } from './raw-decode-plan';

describe('rawWorkerCount by memory', () => {
  it('keeps a small pool where the device has little memory or the window is phone-sized', () => {
    expect(rawWorkerCount(8, { deviceMemory: 4 })).toBe(SMALL_DEVICE_WORKERS);
    expect(rawWorkerCount(8, { deviceMemory: 2 })).toBe(SMALL_DEVICE_WORKERS);
    expect(rawWorkerCount(8, { isSmallWindow: true })).toBe(SMALL_DEVICE_WORKERS);
    expect(rawWorkerCount(1, { isSmallWindow: true })).toBe(1);
  });

  it('keeps the full pool where memory is plenty or unknown', () => {
    expect(rawWorkerCount(8, { deviceMemory: 8 })).toBe(8);
    expect(rawWorkerCount(8, { deviceMemory: undefined })).toBe(8);
    expect(rawWorkerCount(8, { deviceMemory: Number.NaN })).toBe(8);
  });

  it('cuts a frame into as many bands as eight workers would on a small device, two a worker elsewhere', () => {
    expect(rawBandCount(2, { isSmallWindow: true })).toBe(MIN_RAW_BANDS);
    expect(rawBandCount(4)).toBe(8);
    expect(rawBandCount(8)).toBe(16);
  });
});

describe('rawWorkerCount', () => {
  it('uses one worker per core', () => {
    expect(rawWorkerCount(1)).toBe(1);
    expect(rawWorkerCount(6)).toBe(6);
  });

  it('caps the pool on many-core machines', () => {
    expect(rawWorkerCount(32)).toBe(MAX_RAW_WORKERS);
  });

  it('falls back to four workers when the core count is unknown', () => {
    expect(rawWorkerCount(undefined)).toBe(4);
    expect(rawWorkerCount(0)).toBe(4);
    expect(rawWorkerCount(Number.NaN)).toBe(4);
  });
});
