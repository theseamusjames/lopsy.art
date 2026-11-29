import { describe, expect, it } from 'vitest';
import { ZIP_TO_FILE_BYTES, zipToFileThresholdFrom } from './save-file';

describe('zipToFileThresholdFrom', () => {
  it('is a gigabyte unless a development build is told otherwise', () => {
    expect(zipToFileThresholdFrom('', true)).toBe(ZIP_TO_FILE_BYTES);
    expect(zipToFileThresholdFrom('?zip-to-file-at=0', true)).toBe(0);
    expect(zipToFileThresholdFrom('?zip-to-file-at=4096', true)).toBe(4096);
    expect(zipToFileThresholdFrom('?zip-to-file-at=-1', true)).toBe(ZIP_TO_FILE_BYTES);
    expect(zipToFileThresholdFrom('?zip-to-file-at=soon', true)).toBe(ZIP_TO_FILE_BYTES);
    expect(zipToFileThresholdFrom('?zip-to-file-at=0', false)).toBe(ZIP_TO_FILE_BYTES);
  });
});
