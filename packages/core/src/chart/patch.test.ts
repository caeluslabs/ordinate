import { describe, expect, it } from 'vitest';
import { OrdinateError } from '../diagnostics/errors.js';
import { normalizeOptions } from '../normalize/normalize.js';
import { applyChartPatch, cloneOptionSnapshot } from './patch.js';

describe('cloneOptionSnapshot', () => {
  it('deep-clones plain objects and non-data arrays while preserving data, Date, and function references', () => {
    const data = [1, null, 3];
    const when = new Date('2026-01-01T00:00:00Z');
    const formatter = (v: unknown) => String(v);
    const original = {
      title: { text: 'Sales', align: 'left' },
      labels: ['Jan', 'Feb', 'Mar'],
      data,
      axes: { x: { min: when, format: formatter } },
      dropped: undefined,
    };

    const snap = cloneOptionSnapshot(original);
    expect(snap).not.toBe(original);
    expect(snap.title).not.toBe(original.title);
    expect(snap.labels).not.toBe(original.labels);
    expect(snap.data).toBe(data);
    expect(snap.axes.x.min).not.toBe(when);
    expect(snap.axes.x.min).toStrictEqual(when);
    expect(snap.axes.x.format).toBe(formatter);
    expect('dropped' in snap).toBe(false);

    snap.title.text = 'Changed';
    snap.labels[0] = 'Changed';
    expect(original.title.text).toBe('Sales');
    expect(original.labels[0]).toBe('Jan');
  });
});

describe('applyChartPatch', () => {
  it('replaces hierarchy and graph data atomically on a series', () => {
    const branch = { name: 'Total', children: [{ name: 'A', value: 10 }] };
    const leaf = { name: 'New total', value: 12 };
    const current = { series: [{ type: 'treemap', id: 's', data: branch }] };
    const next = applyChartPatch(current, { series: [{ id: 's', data: leaf }] });
    expect(next).toEqual({ series: [{ type: 'treemap', id: 's', data: leaf }] });
    expect(normalizeOptions(next).series).toHaveLength(1);
    const chart = { type: 'sankey', data: { nodes: [], links: [] } };
    const invalid = applyChartPatch(chart, { data: { nodes: [] } });
    expect(() => normalizeOptions(invalid)).toThrow(
      expect.objectContaining({ path: 'data.links' }),
    );
  });

  it('deletes keys reset with null during shorthand series patches (curve toggle regression)', () => {
    const current = {
      type: 'line',
      id: 'mau',
      labels: ['Jan', 'Feb', 'Mar'],
      data: [10, 20, 15],
      smooth: true,
    };

    const toStep = applyChartPatch(current, {
      series: [{ id: 'mau', smooth: null, step: 'after' }],
    });
    expect('smooth' in toStep).toBe(false);
    expect(toStep['step']).toBe('after');
    expect(normalizeOptions(toStep).series[0].spec).toMatchObject({ type: 'line', step: 'after' });

    const toLinear = applyChartPatch(toStep, {
      series: [{ id: 'mau', smooth: false, step: null }],
    });
    expect('step' in toLinear).toBe(false);
    expect(toLinear['smooth']).toBe(false);
    expect(() => normalizeOptions(toLinear)).not.toThrow();

    // Original object stays unmutated
    expect(current.smooth).toBe(true);
    expect('step' in current).toBe(false);
  });

  it('keeps undefined keys unchanged, preserves null inside data arrays, and supports top-level null resets', () => {
    const current = {
      type: 'bar',
      id: 'b',
      title: 'Before',
      subtitle: 'Sub',
      data: [1, 2],
    };
    const nextData = [10, null, 30];
    const patched = applyChartPatch(current, {
      title: undefined,
      subtitle: null,
      data: nextData,
    });
    expect(patched['title']).toBe('Before');
    expect('subtitle' in patched).toBe(false);
    expect(patched['data']).toBe(nextData);
  });

  it('rejects invalid shorthand and canonical patch shapes with OrdinateError', () => {
    const shorthand = { type: 'bar', id: 's1', data: [1, 2] };
    expect(() => applyChartPatch(shorthand, null)).toThrow(OrdinateError);
    expect(() => applyChartPatch(shorthand, { series: 'bad' })).toThrow(OrdinateError);
    expect(() => applyChartPatch(shorthand, { series: [{}] })).toThrow(OrdinateError);
    expect(() => applyChartPatch(shorthand, { series: [{ id: 's1', remove: true }] })).toThrow(
      OrdinateError,
    );
    expect(() => applyChartPatch(shorthand, { series: [{ id: 'other', color: 'red' }] })).toThrow(
      OrdinateError,
    );
    expect(() => applyChartPatch(shorthand, { series: [{ id: 's1', type: 'line' }] })).toThrow(
      OrdinateError,
    );

    const canonical = {
      series: [
        { id: 'a', type: 'bar', data: [1] },
        { id: 'b', type: 'line', data: [2], style: { strokeWidth: 3, opacity: 0.5 } },
      ],
    };
    const merged = applyChartPatch(canonical, {
      series: [
        { id: 'b', style: { opacity: null } },
        { id: 'c', type: 'line', data: [3] },
        { id: 'a', remove: true },
      ],
    });
    const list = merged['series'] as Array<Record<string, unknown>>;
    expect(list.map((s) => s['id'])).toEqual(['b', 'c']);
    expect(list[0]?.['style']).toEqual({ strokeWidth: 3 });

    expect(() => applyChartPatch(canonical, { series: [{ id: 'missing', remove: true }] })).toThrow(
      OrdinateError,
    );
    expect(() => applyChartPatch(canonical, { series: [{ id: 'newOnly', color: 'red' }] })).toThrow(
      OrdinateError,
    );
    expect(() => applyChartPatch(canonical, { series: [{ id: 'a', type: 'pie' }] })).toThrow(
      OrdinateError,
    );
    expect(() =>
      applyChartPatch(canonical, {
        series: [
          { id: 'a', remove: true },
          { id: 'b', remove: true },
        ],
      }),
    ).toThrow(OrdinateError);
    expect(() =>
      applyChartPatch(canonical, { series: [{ id: 'a', remove: 'yes' as never }] }),
    ).toThrow(expect.objectContaining({ code: 'invalid-option', path: 'series[0].remove' }));
  });
});
