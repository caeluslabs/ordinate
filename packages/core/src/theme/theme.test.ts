import { describe, expect, it } from 'vitest';
import { OrdinateError } from '../diagnostics/errors.js';
import { createRegistry } from '../registry/registry.js';
import { resolveColor, resolveTheme, token } from './theme.js';

describe('theme tokens and resolution', () => {
  it('uses the ten default colors in order and matches the first two accent tokens', () => {
    const light = resolveTheme('light');
    expect(light.palette).toEqual([
      '#5AA5FF',
      '#F06565',
      '#FFB454',
      '#F5D76E',
      '#65C98A',
      '#45C4C4',
      '#A78BFA',
      '#F08AB5',
      '#7895B2',
      '#A3A3A3',
    ]);
    expect(light.tokens['accent-1']).toBe(light.palette[0]);
    expect(light.tokens['accent-2']).toBe(light.palette[1]);
    expect(resolveColor(token('accent-1', 0.5), light.tokens)).toBe('rgba(90, 165, 255, 0.5)');
    expect(resolveTheme({ background: '#eee' }).palette).toEqual(light.palette);
    expect(resolveTheme('light', ['#123456']).palette).toEqual(['#123456']);
  });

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

  it('validates and snapshots named themes in isolated registries', () => {
    const first = createRegistry();
    const second = createRegistry();
    const definition = { tokens: { 'accent-1': '#123456' }, palette: ['$accent-1'] };
    const registration = { kind: 'theme', id: 'brand', definition } as const;
    first.use(registration);
    first.use(registration);
    definition.tokens['accent-1'] = '#abcdef';
    definition.palette[0] = '#ffffff';
    expect(resolveTheme('brand', undefined, first).palette).toEqual(['#123456']);
    expect(resolveTheme('brand', ['#fedcba'], first).palette).toEqual(['#fedcba']);
    expect(() => resolveTheme('brand', undefined, second)).toThrow(/Unknown theme/);
    expect(() => resolveTheme('brnd', undefined, first)).toThrow(/Did you mean 'brand'/);
    expect(() => resolveTheme('constructor')).toThrow(/Unknown theme/);
    expect(() => resolveColor('$constructor', {})).toThrow(/Unknown theme token/);
    second.use({ kind: 'theme', id: 'brand', definition: { background: '#abcdef' } });
    expect(resolveTheme('brand', undefined, second).background).toBe('#abcdef');
    expect(() => first.use({ ...registration, definition: {} })).toThrow(/already registered/);
    expect(() => first.use({ ...registration, id: 'light' })).toThrow(/reserved/);
    expect(() => first.use({ ...registration, id: 'dark' })).toThrow(/reserved/);
    for (const invalid of [
      null,
      [],
      new Map(),
      { palette: [] },
      { palette: [undefined] },
      { background: 4 },
      { tokens: { text: '$missing' } },
      { tokens: { text: '$border', border: '$text' } },
      { unexpected: true },
    ]) {
      expect(() => first.use({ kind: 'theme', id: 'bad', definition: invalid })).toThrow(
        OrdinateError,
      );
      expect(first.has('theme', 'bad')).toBe(false);
    }
    expect(() =>
      first.use([
        { kind: 'theme', id: 'rollback', definition: {} },
        { kind: 'theme', id: 'bad', definition: { palette: [] } },
      ]),
    ).toThrow(OrdinateError);
    expect(first.has('theme', 'rollback')).toBe(false);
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
