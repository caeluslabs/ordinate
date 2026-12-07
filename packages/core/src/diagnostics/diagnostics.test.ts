import { describe, expect, it } from 'vitest';
import { OrdinateError } from './errors.js';
import { didYouMean, unknownMessage } from './suggest.js';

describe('didYouMean', () => {
  it('finds typos, including transpositions', () => {
    expect(didYouMean('reveneu', ['month', 'revenue'])).toBe('revenue');
    expect(didYouMean('baar', ['bar', 'line', 'pie'])).toBe('bar');
  });

  it('stays quiet when nothing is close', () => {
    expect(didYouMean('zzzzzz', ['bar', 'line'])).toBeUndefined();
    expect(didYouMean('bad', ['rev', 'margin'])).toBeUndefined();
  });
});

describe('unknownMessage', () => {
  it('combines suggestion and available names', () => {
    expect(unknownMessage('series type', 'baar', ['bar', 'line'])).toBe(
      "Unknown series type 'baar'. Did you mean 'bar'? Available: bar, line.",
    );
  });
});

describe('OrdinateError', () => {
  it('carries a stable code and the option path', () => {
    const error = new OrdinateError('unknown-field', "Unknown field 'x'", {
      path: 'series[0].encode.y',
    });
    expect(error).toBeInstanceOf(Error);
    expect(error.code).toBe('unknown-field');
    expect(error.message).toBe("Unknown field 'x' (at series[0].encode.y)");
  });
});
