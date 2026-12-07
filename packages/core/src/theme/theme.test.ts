import { describe, expect, it } from 'vitest';
import { OrdinateError } from '../diagnostics/errors.js';
import { resolveColor, resolveTheme, token } from './theme.js';

describe('theme tokens and resolution', () => {
  it('formats token() references and validates opacity bounds', () => {
    expect(token('accent-1')).toBe('$accent-1');
    expect(token('accent-2', 0.5)).toBe('$accent-2/50');
    expect(() => token('accent-1', 1.5)).toThrow(OrdinateError);
    expect(() => token('accent-1', -0.1)).toThrow(OrdinateError);
  });

  it('resolves CSS colors, tokens, alpha opacity, and chained references', () => {
    const tokens = {
      'accent-1': '#6366f1',
      alias: '$accent-1/50',
      semi: 'rgba(10, 20, 30, 0.5)',
      named: 'rebeccapurple',
    };
    expect(resolveColor('#fff', tokens)).toBe('#fff');
    expect(resolveColor('$accent-1', tokens)).toBe('#6366f1');
    expect(resolveColor('$accent-1/50', tokens)).toBe('rgba(99, 102, 241, 0.5)');
    expect(resolveColor('$alias/50', tokens)).toBe('rgba(99, 102, 241, 0.25)');
    expect(resolveColor('$semi/50', tokens)).toBe('rgba(10, 20, 30, 0.25)');
    expect(resolveColor('$named/40', tokens)).toContain('color-mix');
  });

  it('rejects missing tokens (with suggestion) and cyclic token references', () => {
    expect(() => resolveColor('$accnt-1', { 'accent-1': '#000' })).toThrow(
      /Did you mean 'accent-1'/,
    );
    expect(() => resolveColor('$a', { a: '$b', b: '$a' })).toThrow(/Cyclic/);
  });

  it('resolves light, dark, inline overrides, and rejects unknown themes', () => {
    expect(resolveTheme('light').background).toBe('#ffffff');
    expect(resolveTheme('dark').background).toBe('#1e293b');
    const inline = resolveTheme({ tokens: { 'accent-1': '#111111' }, background: '$accent-1' });
    expect(inline.background).toBe('#111111');
    expect(inline.tokens['text']).toBe('#334155'); // inherited from light
    expect(() => resolveTheme('lght')).toThrow(/Did you mean 'light'/);
  });
});
