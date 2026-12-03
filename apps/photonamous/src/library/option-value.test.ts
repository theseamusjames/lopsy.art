import { describe, expect, it } from 'vitest';
import { optionValue } from './option-value';

describe('optionValue', () => {
  it('takes only a value one of the options has', () => {
    const options = ['srgb', 'display-p3'] as const;
    expect(optionValue('display-p3', options)).toBe('display-p3');
    expect(optionValue('rec2020', options)).toBeNull();
    expect(optionValue('', options)).toBeNull();
  });
});
